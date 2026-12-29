import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, getCurrentUser } from '../../api/client';
import PageTabs from '../../components/PageTabs';
import AnalyticsTab from './AnalyticsTab';
import ExperimentsTab from './ExperimentsTab';
import FailedPaymentsTab from './FailedPaymentsTab';
import PathTab from './PathTab';
import {
  campaignLabel,
  ENROLMENT_CHANNELS,
  enrolmentCampaignLabel,
  trackingCustomBounds,
  trackingSourceName,
  type EnrolmentChannel,
  type TrackingEnrolment,
  type TrackingEnrolmentChannel,
  type TrackingCount,
  type TrackingRange,
  type TrackingReport,
  type TrackingSourceRow,
  type TrackingTables,
} from '../../../../shared/siteTracking';

const RANGES: Array<{ id: TrackingRange; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'this_week', label: 'This week' },
  { id: 'last_week', label: 'Last week' },
  { id: 'this_month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
  { id: 'custom', label: 'Custom' },
];

const countryNames = typeof Intl.DisplayNames === 'function'
  ? new Intl.DisplayNames(['en'], { type: 'region' })
  : null;

function formatDay(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** "1–29 Nov", "28 Nov – 4 Dec", "1 Dec 2025 – 3 Jan 2026". */
function formatShortRange(start: string, end: string): string {
  const day = (iso: string, withYear: boolean) => {
    const [year, month, date] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) })
      .format(new Date(Date.UTC(year, month - 1, date)));
  };
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  if (start === end) return day(start, false);
  if (start.slice(0, 7) === end.slice(0, 7)) return `${Number(start.slice(8))}–${day(end, false)}`;
  return `${day(start, !sameYear)} – ${day(end, !sameYear)}`;
}

function formatFullDay(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(Date.UTC(year, month - 1, day)));
}

function countryLabel(code: string): string {
  if (code === 'Unknown') return code;
  try {
    return countryNames?.of(code) || code;
  } catch {
    return code;
  }
}

function CountryName({ code }: { code: string }) {
  const name = countryLabel(code);
  const flag = code.toLowerCase();
  if (!/^[a-z]{2}$/.test(flag)) return name;
  return (
    <span className="inline-flex items-center gap-2">
      <img
        src={`https://flagcdn.com/w40/${flag}.png`}
        width={20}
        height={15}
        alt=""
        className="h-[15px] w-5 rounded-sm object-cover"
      />
      {name}
    </span>
  );
}

function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

const CHART_WIDTH = 800;
const CHART_HEIGHT = 220;
const PLOT_LEFT = 68;
const PLOT_RIGHT = 18;
const PLOT_TOP = 16;
const PLOT_BOTTOM = 30;
const TOTAL_SERIES_ID = 'total';

const SERIES_COLOR: Record<string, string> = {
  [TOTAL_SERIES_ID]: '#4f46e5',
  'Google Ads': '#2563eb',
  Meta: '#0ea5e9',
  Direct: '#334155',
  'Organic search': '#059669',
  'Other campaign': '#d97706',
  Referral: '#7c3aed',
};

function seriesColor(id: string): string {
  return SERIES_COLOR[id] ?? '#64748b';
}

function Glyph({ children, className }: { children: ReactNode; className: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {children}
    </svg>
  );
}

function SeriesIcon({ id, className = 'h-4 w-4' }: { id: string; className?: string }) {
  if (id === TOTAL_SERIES_ID) {
    return (
      <Glyph className={className}>
        <circle cx="7.2" cy="7" r="2.15" />
        <circle cx="13.1" cy="7.7" r="1.65" />
        <path d="M3.4 15.6v-.35a3.35 3.35 0 0 1 3.35-3.35h1.2a3.35 3.35 0 0 1 3.05 2" />
        <path d="M12.1 12.3a2.7 2.7 0 0 1 2.7 2.55v.75" />
      </Glyph>
    );
  }
  if (id === 'unique') {
    return (
      <Glyph className={className}>
        <circle cx="10" cy="6.7" r="2.35" />
        <path d="M5.2 15.8v-.55a3.6 3.6 0 0 1 3.6-3.6h2.4a3.6 3.6 0 0 1 3.6 3.6v.55" />
      </Glyph>
    );
  }
  if (id === 'returning') {
    return (
      <Glyph className={className}>
        <path d="M16.3 9.1A6.3 6.3 0 0 0 4.8 6.5" />
        <path d="M4.3 3.7v3.1h3.1" />
        <path d="M3.7 10.9a6.3 6.3 0 0 0 11.5 2.6" />
        <path d="M15.7 16.3v-3.1h-3.1" />
      </Glyph>
    );
  }
  if (id === 'Google Ads') {
    return (
      <Glyph className={className}>
        <path d="M3.6 8.4h2.3L10 5.2v9.6L5.9 11.6H3.6a.9.9 0 0 1-.9-.9V9.3a.9.9 0 0 1 .9-.9z" />
        <path d="M12.1 7.5a3.2 3.2 0 0 1 0 5" />
        <path d="M13.7 5.6a5.6 5.6 0 0 1 0 8.8" />
      </Glyph>
    );
  }
  if (id === 'Meta') {
    return (
      <Glyph className={className}>
        <path d="M10 10c-1.15-1.55-2.15-2.55-3.35-2.55-1.75 0-3 1.55-3 3.55s1.25 3.55 3 3.55c1.2 0 2.2-1 3.35-2.55 1.15 1.55 2.15 2.55 3.35 2.55 1.75 0 3-1.55 3-3.55s-1.25-3.55-3-3.55c-1.2 0-2.2 1-3.35 2.55z" />
      </Glyph>
    );
  }
  if (id === 'Direct') {
    return (
      <Glyph className={className}>
        <rect x="3" y="3.4" width="9.2" height="13.2" rx="1.4" />
        <path d="M8 10h8" />
        <path d="m13.4 7.6 2.6 2.4-2.6 2.4" />
      </Glyph>
    );
  }
  if (id === 'Organic search') {
    return (
      <Glyph className={className}>
        <circle cx="8.6" cy="8.6" r="4.1" />
        <path d="m11.7 11.7 4.1 4.1" />
      </Glyph>
    );
  }
  if (id === 'Other campaign') {
    return (
      <Glyph className={className}>
        <path d="M8.1 3.5h8.2v8.2L10 18.1 3.4 11.5 8.1 3.5z" />
        <circle cx="13.2" cy="6.8" r="0.9" fill="currentColor" stroke="none" />
      </Glyph>
    );
  }
  if (id === 'Referral') {
    return (
      <Glyph className={className}>
        <circle cx="5.4" cy="10" r="1.9" />
        <circle cx="14.5" cy="5.5" r="1.9" />
        <circle cx="14.5" cy="14.5" r="1.9" />
        <path d="m7.1 9.2 5.5-2.7M7.1 10.8l5.5 2.7" />
      </Glyph>
    );
  }
  return (
    <Glyph className={className}>
      <circle cx="10" cy="10" r="3.2" />
    </Glyph>
  );
}

function ChannelLabel({ name }: { name: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span style={{ color: seriesColor(name) }}><SeriesIcon id={name} /></span>
      {name}
    </span>
  );
}

type ChartSeries = { id: string; label: string; color: string; values: number[] };

function chartAxis(peak: number): { max: number; ticks: number[] } {
  if (peak <= 4) return { max: 4, ticks: [0, 1, 2, 3, 4] };
  const rough = peak / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const fraction = rough / power;
  const nice = fraction <= 1.5 ? 1 : fraction <= 3 ? 2 : fraction <= 7 ? 5 : 10;
  const step = nice * power;
  const max = Math.ceil(peak / step) * step;
  const count = Math.round(max / step);
  return {
    max,
    ticks: Array.from({ length: count + 1 }, (_, index) => Math.round(index * step * 1000) / 1000),
  };
}

function formatAxis(value: number): string {
  return Number.isInteger(value)
    ? value.toLocaleString('en-GB')
    : value.toLocaleString('en-GB', { maximumFractionDigits: 1 });
}

function VisitorsChart({ days, series, hidden, onToggle }: {
  days: TrackingReport['days'];
  series: ChartSeries[];
  hidden: ReadonlySet<string>;
  onToggle: (id: string) => void;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  useEffect(() => setActiveIndex(null), [days]);
  const visible = series.filter(item => !hidden.has(item.id));
  const peak = visible.length === 0 ? 0 : Math.max(0, ...visible.flatMap(item => item.values));
  const axis = chartAxis(peak);
  const plotWidth = CHART_WIDTH - PLOT_LEFT - PLOT_RIGHT;
  const plotHeight = CHART_HEIGHT - PLOT_TOP - PLOT_BOTTOM;
  const xAt = (index: number) => (
    days.length === 1 ? PLOT_LEFT + plotWidth / 2 : PLOT_LEFT + (index * plotWidth) / (days.length - 1)
  );
  const yAt = (value: number) => PLOT_TOP + plotHeight - (value / axis.max) * plotHeight;
  const drawn = visible.map(item => ({
    ...item,
    points: item.values.map((value, index) => ({ x: xAt(index), y: yAt(value), date: days[index].date })),
  }));
  const guide = drawn[0]?.points ?? days.map((day, index) => ({ x: xAt(index), y: yAt(0), date: day.date }));
  const active = activeIndex === null ? null : guide[activeIndex] ?? null;
  const showDots = days.length <= 31;

  function nearestIndex(clientX: number, clientY: number, svg: SVGSVGElement): number | null {
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const x = ((clientX - rect.left) / rect.width) * CHART_WIDTH;
    const y = ((clientY - rect.top) / rect.height) * CHART_HEIGHT;
    if (x < PLOT_LEFT - 8 || x > CHART_WIDTH - PLOT_RIGHT + 8 || y < PLOT_TOP - 12 || y > CHART_HEIGHT - 4) return null;
    let nearest = 0;
    let best = Infinity;
    guide.forEach((point, index) => {
      const distance = Math.abs(point.x - x);
      if (distance < best) {
        best = distance;
        nearest = index;
      }
    });
    return nearest;
  }

  function toggle(id: string) {
    onToggle(id);
    setActiveIndex(null);
  }

  if (days.length === 0) return <p className="text-sm text-slate-400">No visits yet.</p>;

  const tooltipAlign = !active ? 'center' : active.x < PLOT_LEFT + 110 ? 'left' : active.x > CHART_WIDTH - PLOT_RIGHT - 110 ? 'right' : 'center';
  const tooltipAbove = !active || active.y > 72;

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {series.map(item => {
          const on = !hidden.has(item.id);
          return (
            <label
              key={item.id}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-2.5 py-1 text-sm transition ${on ? 'border-slate-200 bg-white text-slate-700 shadow-sm' : 'border-slate-200 bg-slate-50 text-slate-400'}`}
            >
              <input
                type="checkbox"
                className="h-3.5 w-3.5 cursor-pointer"
                style={{ accentColor: item.color }}
                checked={on}
                onChange={() => toggle(item.id)}
              />
              <span style={{ color: on ? item.color : undefined }}>
                <SeriesIcon id={item.id} />
              </span>
              {item.label}
            </label>
          );
        })}
      </div>
      {visible.length === 0 ? <p className="mt-3 text-sm text-slate-400">Tick a channel to draw its line.</p> : null}
      <div className="relative mt-3 w-full" style={{ aspectRatio: `${CHART_WIDTH} / ${CHART_HEIGHT}` }}>
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          className="h-full w-full"
          role="group"
          aria-label="Visits by channel over the selected period"
          onPointerMove={event => {
            const nearest = nearestIndex(event.clientX, event.clientY, event.currentTarget);
            setActiveIndex(current => current === nearest ? current : nearest);
          }}
          onPointerLeave={() => setActiveIndex(null)}
        >
          {axis.ticks.map(tick => {
            const y = yAt(tick);
            return (
              <g key={tick}>
                <line x1={PLOT_LEFT} y1={y} x2={CHART_WIDTH - PLOT_RIGHT} y2={y} stroke="#e2e8f0" strokeWidth="1" />
                <text x={PLOT_LEFT - 8} y={y + 4} textAnchor="end" fill="#64748b" fontSize="12">
                  {formatAxis(tick)}
                </text>
              </g>
            );
          })}
          {drawn.map(item => {
            const line = item.points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
            const width = item.id === TOTAL_SERIES_ID ? 2.75 : 2;
            return (
              <g key={item.id}>
                {item.points.length > 1 ? (
                  <path d={line} fill="none" stroke={item.color} strokeWidth={width} strokeLinejoin="round" strokeLinecap="round" />
                ) : null}
                {showDots ? item.points.map(point => (
                  <circle key={`${item.id}-${point.date}`} cx={point.x} cy={point.y} r={item.points.length === 1 ? 5 : 2.5} fill={item.color} />
                )) : null}
              </g>
            );
          })}
          {active ? (
            <g>
              <line x1={active.x} y1={PLOT_TOP} x2={active.x} y2={PLOT_TOP + plotHeight} stroke="#c7d2fe" strokeWidth="1" />
              {drawn.map(item => {
                const point = item.points[activeIndex ?? -1];
                if (!point) return null;
                return <circle key={item.id} cx={point.x} cy={point.y} r="4.5" fill="#ffffff" stroke={item.color} strokeWidth="2.25" />;
              })}
            </g>
          ) : null}
          {guide.filter((_, index) => days.length <= 8 || index % Math.ceil(days.length / 6) === 0 || index === guide.length - 1).map(point => {
            const anchor = point.x <= PLOT_LEFT + 1 ? 'start' : point.x >= PLOT_LEFT + plotWidth - 1 ? 'end' : 'middle';
            return (
              <text key={point.date} x={point.x} y={CHART_HEIGHT - 8} textAnchor={anchor} fill="#64748b" fontSize="12">
                {formatDay(point.date)}
              </text>
            );
          })}
        </svg>
        {active && activeIndex !== null && visible.length > 0 ? (
          <div
            className="pointer-events-none absolute z-10 min-w-[10rem] rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs text-white shadow-lg"
            style={{
              left: `${(active.x / CHART_WIDTH) * 100}%`,
              top: `${(active.y / CHART_HEIGHT) * 100}%`,
              transform: `${tooltipAlign === 'left' ? 'translate(0, 0)' : tooltipAlign === 'right' ? 'translate(-100%, 0)' : 'translate(-50%, 0)'} ${tooltipAbove ? 'translateY(calc(-100% - 12px))' : 'translateY(12px)'}`,
            }}
          >
            <p className="font-medium">{formatDay(active.date)}</p>
            <ul className="mt-1 space-y-0.5">
              {drawn.map(item => (
                <li key={item.id} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-slate-200">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: item.color }} />
                    {item.label}
                  </span>
                  <span className="tabular-nums">{(item.values[activeIndex] ?? 0).toLocaleString('en-GB')}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** "+12%" in green, "−8%" in red, "New" when the comparison period had none. */
function Change({ now, before, className = '' }: { now: number; before: number | undefined; className?: string }) {
  if (before === undefined) return null;
  const title = `${before.toLocaleString('en-GB')} in the comparison period`;
  if (before === 0) {
    return now === 0
      ? <span className={`text-slate-300 ${className}`} title={title}>–</span>
      : <span className={`text-emerald-600 ${className}`} title={title}>New</span>;
  }
  const percent = ((now - before) / before) * 100;
  const rounded = Math.abs(percent) < 10 ? Math.round(percent * 10) / 10 : Math.round(percent);
  if (rounded === 0) return <span className={`text-slate-400 ${className}`} title={title}>0%</span>;
  const up = rounded > 0;
  return (
    <span className={`${up ? 'text-emerald-600' : 'text-red-600'} ${className}`} title={title}>
      {up ? '▲' : '▼'} {Math.abs(rounded).toLocaleString('en-GB')}%
    </span>
  );
}

function VisitStat({ icon, tint, value, label, hint, previous, compareLabel }: {
  icon: string;
  tint: string;
  value: number;
  label: string;
  hint?: string;
  previous?: number;
  compareLabel?: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-3">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tint}`}>
        <SeriesIcon id={icon} className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <p className="text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{value.toLocaleString('en-GB')}</p>
        <p className="text-sm text-slate-600">{label}</p>
        {previous !== undefined ? (
          <p className="text-xs text-slate-400">
            <Change now={value} before={previous} className="font-medium" /> vs {previous.toLocaleString('en-GB')}{compareLabel ? ` (${compareLabel})` : ''}
          </p>
        ) : null}
        {hint ? <p className="text-xs text-slate-400">{hint}</p> : null}
      </div>
    </div>
  );
}

function CountTable({ title, rows, label, pageSize }: {
  title: string;
  rows: TrackingCount[];
  label: (value: string, row: TrackingCount) => ReactNode;
  /** Shows this many rows at a time with Previous / Next; without it every row shows. */
  pageSize?: number;
}) {
  const [page, setPage] = useState(0);
  const pages = pageSize ? Math.max(1, Math.ceil(rows.length / pageSize)) : 1;
  useEffect(() => setPage(0), [rows]);
  const current = Math.min(page, pages - 1);
  const shown = pageSize ? rows.slice(current * pageSize, (current + 1) * pageSize) : rows;
  const compared = rows.some(row => row.previous !== undefined);
  return (
    <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
      {rows.length === 0 ? <p className="mt-3 text-sm text-slate-400">No visits yet.</p> : (
        <table className="mt-3 w-full text-sm">
          {compared ? (
            <thead>
              <tr className="text-left text-xs text-slate-400">
                <th className="pb-2 font-medium" />
                <th className="pb-2 text-right font-medium">Visitors</th>
                <th className="w-20 pb-2 text-right font-medium">Change</th>
              </tr>
            </thead>
          ) : null}
          <tbody>
            {shown.map(row => (
              <tr key={row.label} className="border-t border-slate-100">
                <td className="py-2 pr-3 text-slate-700">{label(row.label, row)}</td>
                <td className="py-2 text-right font-medium text-slate-900">{row.visitors.toLocaleString('en-GB')}</td>
                {compared ? (
                  <td className="py-2 text-right text-xs tabular-nums"><Change now={row.visitors} before={row.previous} /></td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {pageSize && rows.length > pageSize ? (
        <div className="mt-auto flex items-center justify-between gap-2 pt-3 text-xs text-slate-500">
          <span>
            {(current * pageSize + 1).toLocaleString('en-GB')}–{Math.min(rows.length, (current + 1) * pageSize).toLocaleString('en-GB')} of {rows.length.toLocaleString('en-GB')}
          </span>
          <span className="flex gap-1">
            <button
              type="button"
              className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:cursor-default disabled:opacity-40"
              disabled={current === 0}
              onClick={() => setPage(current - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:cursor-default disabled:opacity-40"
              disabled={current >= pages - 1}
              onClick={() => setPage(current + 1)}
            >
              Next
            </button>
          </span>
        </div>
      ) : null}
    </section>
  );
}

function SourceTable({ rows }: { rows: TrackingSourceRow[] }) {
  const compared = rows.some(row => row.previous !== undefined);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-800">Source</h2>
      {rows.length === 0 ? <p className="mt-3 text-sm text-slate-400">No source yet.</p> : (
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-400">
              <th className="pb-2 font-medium">Source</th>
              <th className="pb-2 font-medium">Medium</th>
              <th className="pb-2 text-right font-medium">Visitors</th>
              {compared ? <th className="w-20 pb-2 text-right font-medium">Change</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={`${row.source}-${row.medium}`} className="border-t border-slate-100">
                <td className="py-2 pr-3 text-slate-700">
                  {row.source}
                  {trackingSourceName(row.source) ? (
                    <span className="ml-2 text-xs text-slate-400">{trackingSourceName(row.source)}</span>
                  ) : null}
                </td>
                <td className="py-2 pr-3 text-slate-500">{row.medium}</td>
                <td className="py-2 text-right font-medium text-slate-900">{row.visitors.toLocaleString('en-GB')}</td>
                {compared ? (
                  <td className="py-2 text-right text-xs tabular-nums"><Change now={row.visitors} before={row.previous} /></td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const META_CHANNELS: EnrolmentChannel[] = ['meta_tagged', 'meta_untagged'];

function moneyList(rows: Array<{ currency: string; amount: number }>): string {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.amount);
  if (totals.size === 0) return formatMoney(0, 'USD');
  return [...totals].map(([currency, amount]) => formatMoney(amount, currency)).join(' + ');
}

function orderCount(rows: Array<{ orders: number }>): number {
  return rows.reduce((sum, row) => sum + row.orders, 0);
}

function enrolmentKey(row: TrackingEnrolment): string {
  return `${row.channel}|${row.campaign}|${row.source}|${row.currency}`;
}

/** "vs 12 orders · $3,400 (1–29 Nov)" for a summary tile. */
function earlierText(rows: TrackingEnrolmentChannel[], compareLabel?: string): string {
  const orders = orderCount(rows);
  const range = compareLabel ? ` (${compareLabel})` : '';
  return `vs ${orders.toLocaleString('en-GB')} ${orders === 1 ? 'order' : 'orders'} · ${moneyList(rows)}${range}`;
}

function PaidEnrolments({ channels, rows, previousChannels, previousRows, compareLabel }: {
  channels: TrackingEnrolmentChannel[];
  rows: TrackingEnrolment[];
  previousChannels?: TrackingEnrolmentChannel[];
  previousRows?: TrackingEnrolment[];
  compareLabel?: string;
}) {
  const total = orderCount(channels);
  const meta = channels.filter(row => META_CHANNELS.includes(row.channel));
  const google = channels.filter(row => row.channel === 'google');
  const earlier = previousChannels;
  const earlierMeta = earlier?.filter(row => META_CHANNELS.includes(row.channel));
  const earlierGoogle = earlier?.filter(row => row.channel === 'google');
  const earlierByKey = new Map<string, number>();
  for (const row of previousRows ?? []) earlierByKey.set(enrolmentKey(row), (earlierByKey.get(enrolmentKey(row)) ?? 0) + row.orders);
  const metaTagged = orderCount(channels.filter(row => row.channel === 'meta_tagged'));
  const metaUntagged = orderCount(channels.filter(row => row.channel === 'meta_untagged'));

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-800">Paid enrolments by source</h2>
      <p className="mt-1 text-xs text-slate-500">
        Each enrolment is credited to the last ad click we recorded on the device the buyer paid with.
      </p>
      {compareLabel && earlier ? (
        <p className="mt-1 text-xs text-slate-400">
          Change compares orders with {compareLabel}. Hover a change to see the earlier number.
        </p>
      ) : null}
      {total === 0 ? (
        <p className="mt-3 text-sm text-slate-400">
          No paid enrolments in this period.
          {earlier && orderCount(earlier) > 0 ? ` ${earlierText(earlier, compareLabel).replace(/^vs /, 'There were ')}.` : ''}
        </p>
      ) : (
        <>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <SummaryTile label="Paid enrolments" orders={total} amount={moneyList(channels)} earlier={earlier} compareLabel={compareLabel} />
            <SummaryTile
              label="From Meta (Facebook / Instagram)"
              orders={orderCount(meta)}
              amount={moneyList(meta)}
              note={`${metaTagged} with a campaign tag, ${metaUntagged} without`}
              accent="text-blue-700"
              earlier={earlierMeta}
              compareLabel={compareLabel}
            />
            <SummaryTile
              label="From Google Ads"
              orders={orderCount(google)}
              amount={moneyList(google)}
              accent="text-emerald-700"
              earlier={earlierGoogle}
              compareLabel={compareLabel}
            />
          </div>

          <table className="mt-4 w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-400">
                <th className="pb-2 font-medium">Where they came from</th>
                <th className="pb-2 text-right font-medium">Orders</th>
                <th className="pb-2 text-right font-medium">Amount</th>
                {earlier ? <th className="pb-2 pl-3 text-right font-medium">Change</th> : null}
              </tr>
            </thead>
            <tbody>
              {ENROLMENT_CHANNELS.map(def => {
                const channelRows = channels.filter(row => row.channel === def.id);
                if (channelRows.length === 0) return null;
                return (
                  <ChannelGroup
                    key={def.id}
                    label={def.label}
                    help={def.help}
                    totals={channelRows}
                    campaigns={rows.filter(row => row.channel === def.id)}
                    earlierOrders={earlier ? orderCount(earlier.filter(row => row.channel === def.id)) : undefined}
                    earlierByKey={earlier ? earlierByKey : undefined}
                  />
                );
              })}
            </tbody>
          </table>

          <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            <p className="font-semibold text-slate-700">Why Meta Ads Manager shows more sales than this</p>
            <ul className="mt-1 list-disc space-y-1 pl-4">
              <li>
                Meta counts a sale if the buyer <strong>clicked an ad in the last 7 days, or only saw one in the last day</strong>.
                It matches buyers by email and phone. This page only counts a click we actually recorded.
              </li>
              <li>
                Meta also counts buyers who clicked on their phone and paid on another device, or whose Instagram
                in-app browser lost the click before checkout.
              </li>
              <li>
                For the closest match, set Ads Manager attribution to <strong>1-day click</strong> and compare it
                with the Meta total above.
              </li>
              <li>
                Ads without URL parameters land under "Meta click, no campaign tag". To see every campaign here, add
                <code className="mx-1 rounded bg-white px-1">{'utm_source=fb&utm_medium=paid&utm_campaign={{campaign.id}}'}</code>
                to the URL parameters of every ad and boosted post.
              </li>
            </ul>
          </div>
        </>
      )}
    </section>
  );
}

function SummaryTile({ label, orders, amount, note, accent = 'text-slate-900', earlier, compareLabel }: {
  label: string;
  orders: number;
  amount: string;
  note?: string;
  accent?: string;
  earlier?: TrackingEnrolmentChannel[];
  compareLabel?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 flex items-baseline gap-2">
        <span className={`text-2xl font-semibold ${accent}`}>{orders.toLocaleString('en-GB')}</span>
        {earlier ? <Change now={orders} before={orderCount(earlier)} className="text-xs font-medium" /> : null}
      </p>
      <p className="text-xs text-slate-500">{amount}</p>
      {earlier ? <p className="text-xs text-slate-400">{earlierText(earlier, compareLabel)}</p> : null}
      {note ? <p className="mt-1 text-xs text-slate-400">{note}</p> : null}
    </div>
  );
}

function ChannelGroup({ label, help, totals, campaigns, earlierOrders, earlierByKey }: {
  label: string;
  help: string;
  totals: TrackingEnrolmentChannel[];
  campaigns: TrackingEnrolment[];
  earlierOrders?: number;
  earlierByKey?: Map<string, number>;
}) {
  const showCampaigns = campaigns.some(row => row.campaign || row.source);
  return (
    <>
      <tr className="border-t border-slate-200 align-top">
        <td className="pb-1 pr-3 pt-3">
          <p className="font-medium text-slate-800">{label}</p>
          <p className="text-xs text-slate-400">{help}</p>
        </td>
        <td className="pt-3 text-right font-semibold text-slate-900">{orderCount(totals).toLocaleString('en-GB')}</td>
        <td className="pt-3 text-right font-semibold text-slate-900">{moneyList(totals)}</td>
        {earlierByKey ? (
          <td className="pl-3 pt-3 text-right text-xs font-medium">
            <Change now={orderCount(totals)} before={earlierOrders ?? 0} />
          </td>
        ) : null}
      </tr>
      {showCampaigns ? campaigns.map(row => (
        <tr key={`${row.channel}-${row.campaign}-${row.source}-${row.currency}`} className="text-slate-600">
          <td className="py-1 pl-4 pr-3 text-xs">{enrolmentCampaignLabel(row)}</td>
          <td className="py-1 text-right text-xs">{row.orders.toLocaleString('en-GB')}</td>
          <td className="py-1 text-right text-xs">{formatMoney(row.amount, row.currency)}</td>
          {earlierByKey ? (
            <td className="py-1 pl-3 text-right text-xs">
              <Change now={row.orders} before={earlierByKey.get(enrolmentKey(row)) ?? 0} />
            </td>
          ) : null}
        </tr>
      )) : null}
    </>
  );
}

type TrackingBreakdown = TrackingTables;

const EMPTY_BREAKDOWN: TrackingBreakdown = {
  visitors: 0,
  uniqueVisits: 0,
  returningVisits: 0,
  channels: [],
  campaigns: [],
  landingPages: [],
  countries: [],
  devices: [],
  locales: [],
  sources: [],
};

function VisitsTab({ query, showSales }: { query: string | null; showSales: boolean }) {
  const [report, setReport] = useState<TrackingReport | null>(null);
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [breakdown, setBreakdown] = useState<{ key: string; data: TrackingBreakdown } | null>(null);
  const [breakdownError, setBreakdownError] = useState('');

  const allChannels = report?.channels.map(row => row.label) ?? [];
  const tickedChannels = allChannels.filter(name => !hidden.has(name));
  const filtering = tickedChannels.length < allChannels.length;
  const breakdownQuery = query && filtering && tickedChannels.length > 0
    ? `${query.replace('/analytics/tracking?', '/analytics/tracking/breakdown?')}&channels=${encodeURIComponent(tickedChannels.join(','))}`
    : null;

  useEffect(() => {
    if (!breakdownQuery) {
      setBreakdownError('');
      return undefined;
    }
    let cancelled = false;
    setBreakdownError('');
    api.get<TrackingBreakdown>(breakdownQuery)
      .then(data => {
        if (!cancelled) setBreakdown({ key: breakdownQuery, data });
      })
      .catch(err => {
        if (!cancelled) setBreakdownError(err instanceof Error ? err.message : 'Could not filter the tables');
      });
    return () => {
      cancelled = true;
    };
  }, [breakdownQuery]);

  function toggleSeries(id: string) {
    setHidden(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  useEffect(() => {
    if (!query) {
      setReport(null);
      setError('');
      return undefined;
    }
    let cancelled = false;
    setError('');
    api.get<TrackingReport>(query)
      .then(data => {
        if (!cancelled) setReport(data);
      })
      .catch(err => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load tracking');
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  if (!query) return null;

  // The tables follow the channel ticks; "Total visits" only toggles its own line.
  const tables: TrackingBreakdown | null = !report ? null
    : !filtering ? report
    : tickedChannels.length === 0 ? EMPTY_BREAKDOWN
    : breakdown?.data ?? null;
  const tablesStale = filtering && tickedChannels.length > 0 && breakdown?.key !== breakdownQuery;
  const stats: TrackingTables | null = tables ?? report;
  const comparedWith = report?.previous;
  const compareLabel = comparedWith ? formatShortRange(comparedWith.start, comparedWith.end) : undefined;

  return (
    <>
        {error ? <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div> : null}
        {!report && !error ? <p className="text-sm text-slate-500">Loading tracking…</p> : null}
        {report ? (
          <>
            <section className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className={`grid gap-3 transition-opacity sm:grid-cols-3 ${tablesStale ? 'opacity-50' : ''}`}>
                <VisitStat
                  icon={TOTAL_SERIES_ID}
                  tint="bg-indigo-50 text-indigo-600"
                  value={(stats ?? report).visitors}
                  label={filtering ? 'Visits from ticked channels' : 'Total visits'}
                  hint={`${formatFullDay(report.start)} – ${formatFullDay(report.end)}`}
                  previous={(stats ?? report).previous?.visitors}
                  compareLabel={compareLabel}
                />
                <VisitStat
                  icon="unique"
                  tint="bg-sky-50 text-sky-600"
                  value={(stats ?? report).uniqueVisits}
                  label="Unique visits"
                  previous={(stats ?? report).previous?.uniqueVisits}
                  compareLabel={compareLabel}
                />
                <VisitStat
                  icon="returning"
                  tint="bg-emerald-50 text-emerald-600"
                  value={(stats ?? report).returningVisits}
                  label="Returning visits"
                  previous={(stats ?? report).previous?.returningVisits}
                  compareLabel={compareLabel}
                />
              </div>
              <div className="mt-4">
                <VisitorsChart
                  hidden={hidden}
                  onToggle={toggleSeries}
                  days={report.days}
                  series={[
                    {
                      id: TOTAL_SERIES_ID,
                      label: 'Total visits',
                      color: seriesColor(TOTAL_SERIES_ID),
                      values: report.days.map(day => day.visitors),
                    },
                    ...report.channels.map(row => ({
                      id: row.label,
                      label: row.label,
                      color: seriesColor(row.label),
                      values: report.days.map(day => day.channels[row.label] ?? 0),
                    })),
                  ]}
                />
              </div>
            </section>
            {filtering ? (
              <p className="text-xs text-slate-500">
                The figures above and the tables below count only visits from: {tickedChannels.length === 0 ? 'no channel ticked' : tickedChannels.join(', ')}.
                {tablesStale && !breakdownError ? ' Updating…' : ''}
                {showSales ? ' Paid enrolments are not filtered.' : ''}
              </p>
            ) : null}
            {breakdownError ? <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{breakdownError}</div> : null}
            {tables ? (
              <div className={`space-y-3 transition-opacity ${tablesStale ? 'opacity-50' : ''}`}>
                <div className="grid gap-3 lg:grid-cols-2">
                  <CountTable title="Channel" rows={tables.channels} label={value => <ChannelLabel name={value} />} />
                  <CountTable
                    title="Campaign"
                    rows={tables.campaigns}
                    label={(value, row) => campaignLabel(value, { meta: row.meta, google: row.google })}
                  />
                  <CountTable title="Landing page" rows={tables.landingPages} label={value => value} pageSize={10} />
                  <CountTable title="Country" rows={tables.countries} label={code => <CountryName code={code} />} pageSize={10} />
                  <CountTable title="Device" rows={tables.devices} label={value => value} />
                  <CountTable title="Language" rows={tables.locales} label={value => value === 'ar' ? 'Arabic' : 'English'} />
                </div>
                <SourceTable rows={tables.sources} />
              </div>
            ) : <p className="text-sm text-slate-500">Filtering tables…</p>}
            {showSales ? <PaidEnrolments
                channels={report.enrolmentChannels ?? []}
                rows={report.enrolments}
                previousChannels={report.previousEnrolmentChannels}
                previousRows={report.previousEnrolments}
                compareLabel={report.previousEnrolmentChannels ? compareLabel : undefined}
              /> : null}
          </>
        ) : null}
    </>
  );
}

function trackingPath(base: string, range: TrackingRange, start: string, end: string): string | null {
  if (range !== 'custom') return `${base}?range=${range}`;
  const bounds = trackingCustomBounds(start, end);
  if (!bounds) return null;
  return `${base}?range=custom&start=${bounds.start}&end=${bounds.end}`;
}

export default function Tracking() {
  const showSales = getCurrentUser()?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const tab = requestedTab === 'analytics' || requestedTab === 'path' || requestedTab === 'experiments' || (showSales && requestedTab === 'failed-payments')
    ? requestedTab
    : 'visits';
  const [range, setRange] = useState<TrackingRange>('this_month');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  useEffect(() => {
    if (!showSales && requestedTab === 'failed-payments') {
      setSearchParams(new URLSearchParams(), { replace: true });
    }
  }, [showSales, requestedTab, setSearchParams]);

  const visitsQuery = trackingPath('/analytics/tracking', range, start, end);
  const pathsQuery = trackingPath('/analytics/paths', range, start, end);
  const analyticsQuery = trackingPath('/analytics/ga4', range, start, end);
  const failedPaymentsQuery = trackingPath('/analytics/failed-payments', range, start, end);

  function setTab(next: string) {
    const params = new URLSearchParams();
    if (next !== 'visits') params.set('tab', next);
    setSearchParams(params, { replace: true });
  }

  return (
    <div className="flex h-full flex-col">
      <PageTabs
        tabs={[
          { id: 'visits', label: 'Visits' },
          { id: 'path', label: 'Path' },
          { id: 'analytics', label: 'Analytics' },
          { id: 'experiments', label: 'Experiment A/B' },
          ...(showSales ? [{ id: 'failed-payments', label: 'Failed Payments' }] : []),
        ]}
        value={tab}
        onChange={setTab}
      />
      <div className="min-h-0 flex-1 overflow-auto bg-slate-50">
        <div className={`mx-auto space-y-4 p-6 ${tab === 'failed-payments' ? 'max-w-[90rem]' : 'max-w-7xl'}`}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Tracking</h1>
              <p className="mt-1 text-sm text-slate-500">
                {tab === 'experiments'
                  ? 'Set the entry URL, the pages, and how much traffic each page gets.'
                  : tab === 'path'
                    ? 'Each session is listed on its own, in the order the pages were opened. The score shows where people leave without buying.'
                  : tab === 'analytics'
                    ? (showSales
                      ? 'Sessions and pages come from GA4. Orders and revenue come from production payments.'
                      : 'Sessions and pages come from GA4.')
                    : tab === 'failed-payments'
                      ? 'Checkouts that closed without payment, and the reminders sent afterwards.'
                      : 'One person a day. Channel, campaign, and landing page come from the address they opened.'}
              </p>
            </div>
            {tab === 'experiments' ? null : (
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs font-semibold text-slate-500">
                Period
                <select
                  className="input mt-1 w-auto py-1 text-xs"
                  value={range}
                  onChange={event => setRange(event.target.value as TrackingRange)}
                >
                  {RANGES.map(option => (
                    <option key={option.id} value={option.id}>{option.label}</option>
                  ))}
                </select>
              </label>
              {range === 'custom' ? (
                <>
                  <label className="text-xs font-semibold text-slate-500">
                    Start date
                    <input
                      type="date"
                      className="input mt-1 w-auto py-1 text-xs"
                      value={start}
                      max={end || undefined}
                      onChange={event => setStart(event.target.value)}
                    />
                  </label>
                  <label className="text-xs font-semibold text-slate-500">
                    End date
                    <input
                      type="date"
                      className="input mt-1 w-auto py-1 text-xs"
                      value={end}
                      min={start || undefined}
                      onChange={event => setEnd(event.target.value)}
                    />
                  </label>
                </>
              ) : null}
            </div>
            )}
          </div>
          {tab !== 'experiments' && range === 'custom' && !visitsQuery ? <p className="text-sm text-slate-500">Choose a start date and an end date within one year.</p> : null}
          {tab === 'visits' ? <VisitsTab query={visitsQuery} showSales={showSales} /> : null}
          {tab === 'path' ? <PathTab query={pathsQuery} /> : null}
          {tab === 'analytics' ? <AnalyticsTab query={analyticsQuery} showSales={showSales} /> : null}
          {tab === 'experiments' ? <ExperimentsTab /> : null}
          {tab === 'failed-payments' && showSales ? <FailedPaymentsTab query={failedPaymentsQuery} /> : null}
        </div>
      </div>
    </div>
  );
}
