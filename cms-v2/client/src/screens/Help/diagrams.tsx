import type { ReactNode } from 'react';

// Simple flow diagrams drawn with boxes and SVG arrows. Each step is a box;
// a step given as an array becomes a stacked branch (for example
// "staging" above "production").

type Tone = 'vault' | 'cloud' | 'site' | 'store' | 'alert' | 'neutral';

type Box = { title: string; sub?: string; tone?: Tone };
type Step = Box | Box[];

const TONES: Record<Tone, string> = {
  vault: 'border-brand/40 bg-brand/5 text-brand',
  cloud: 'border-orange-300 bg-orange-50 text-orange-900',
  site: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  store: 'border-violet-300 bg-violet-50 text-violet-900',
  alert: 'border-rose-300 bg-rose-50 text-rose-900',
  neutral: 'border-slate-300 bg-white text-slate-800',
};

const LEGEND: Array<[Tone, string]> = [
  ['vault', 'In the Vault'],
  ['store', 'Storyblok / Stripe / Zenler'],
  ['cloud', 'Cloudflare'],
  ['site', 'Live website'],
  ['alert', 'Alert or problem'],
];

function BoxView({ box }: { box: Box }) {
  return (
    <div className={`min-w-[8.5rem] max-w-[13rem] rounded-lg border-2 px-3 py-2 text-center ${TONES[box.tone ?? 'neutral']}`}>
      <div className="text-[13px] font-semibold leading-snug">{box.title}</div>
      {box.sub ? <div className="mt-0.5 text-[11px] leading-snug opacity-80">{box.sub}</div> : null}
    </div>
  );
}

function Arrow({ label }: { label?: string }) {
  return (
    <div className="flex shrink-0 flex-col items-center justify-center px-1 text-slate-400">
      {label ? <span className="mb-0.5 max-w-[6rem] text-center text-[10px] font-medium leading-tight text-slate-500">{label}</span> : null}
      <svg width="34" height="14" viewBox="0 0 34 14" aria-hidden="true">
        <line x1="0" y1="7" x2="26" y2="7" stroke="currentColor" strokeWidth="2" />
        <path d="M24 1 L33 7 L24 13 Z" fill="currentColor" />
      </svg>
    </div>
  );
}

export function Flow({ title, steps, labels = [], note }: { title: string; steps: Step[]; labels?: string[]; note?: ReactNode }) {
  const usedTones = new Set<Tone>();
  steps.forEach(step => (Array.isArray(step) ? step : [step]).forEach(box => usedTones.add(box.tone ?? 'neutral')));
  return (
    <figure className="my-6 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <figcaption className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Diagram: {title}</figcaption>
      <div className="flex flex-wrap items-center gap-y-3">
        {steps.map((step, index) => (
          <div key={index} className="flex items-center">
            {index > 0 ? <Arrow label={labels[index - 1]} /> : null}
            {Array.isArray(step) ? (
              <div className="flex flex-col gap-2 border-l-2 border-dashed border-slate-300 pl-2">
                {step.map((box, i) => <BoxView key={i} box={box} />)}
              </div>
            ) : (
              <BoxView box={step} />
            )}
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-3">
        {LEGEND.filter(([tone]) => usedTones.has(tone)).map(([tone, text]) => (
          <span key={tone} className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <span className={`h-3 w-3 rounded border-2 ${TONES[tone]}`} />
            {text}
          </span>
        ))}
      </div>
      {note ? <p className="mt-2 text-xs text-slate-500">{note}</p> : null}
    </figure>
  );
}

export function RedirectFlow() {
  return (
    <Flow
      title="How a redirect reaches the website"
      steps={[
        { title: 'Add or upload', sub: 'Settings → Redirects', tone: 'vault' },
        { title: 'Saved in the Vault', sub: 'Not live yet', tone: 'vault' },
        [
          { title: 'Staging list', sub: 'Cloudflare Bulk Redirects', tone: 'cloud' },
          { title: 'Production list', sub: 'Cloudflare Bulk Redirects', tone: 'cloud' },
        ],
        { title: 'Visitor opens old URL', sub: 'Cloudflare sends a 301/302', tone: 'site' },
        { title: 'Lands on new URL', tone: 'site' },
      ]}
      labels={['', 'Publish', '', '']}
      note="Publishing to production also publishes to staging. Cloudflare answers before the website is reached, so the redirect works even if the old page still exists."
    />
  );
}

export function RedirectStatusLegend() {
  const rows: Array<[string, string, string]> = [
    ['bg-emerald-100 text-emerald-800', 'Published', 'Live on production (and staging).'],
    ['bg-amber-100 text-amber-800', 'Staging', 'Live on staging only. Use this to test first.'],
    ['bg-rose-100 text-rose-800', 'Disabled / not published', 'Saved in the Vault but not live anywhere.'],
  ];
  return (
    <div className="my-4 grid gap-2 sm:grid-cols-3">
      {rows.map(([chip, label, text]) => (
        <div key={label} className="rounded-lg border border-slate-200 bg-white p-3">
          <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${chip}`}>{label}</span>
          <p className="mt-1.5 text-xs text-slate-600">{text}</p>
        </div>
      ))}
    </div>
  );
}

export function SitemapFlow() {
  return (
    <Flow
      title="How a page gets into the sitemap"
      steps={[
        { title: 'Publish page', sub: 'in Storyblok', tone: 'store' },
        { title: 'Webhook to Vault', sub: 'automatic, a few seconds', tone: 'vault' },
        [
          { title: 'Row turned On', sub: 'new or republished page', tone: 'vault' },
          { title: 'Row stays Off', sub: 'turned off by an admin, or in drafts / component-library', tone: 'neutral' },
        ],
        { title: 'sitemap.xml', sub: 'only On rows are listed', tone: 'site' },
        { title: 'Google + Health check', sub: 'crawled and pinged hourly', tone: 'site' },
      ]}
      labels={['', 'Vault decides', '', '']}
      note="Unpublishing or deleting a page in Storyblok turns its row Off automatically."
    />
  );
}

export function PriceFlow() {
  return (
    <Flow
      title="Where a course price on the website comes from"
      steps={[
        [
          { title: 'Prices configuration', sub: 'rules per qualification: durations, exam months', tone: 'vault' },
          { title: 'Manage Prices', sub: 'USD list price, discount, duration, default', tone: 'vault' },
        ],
        { title: 'Prices API', sub: 'read on every page view', tone: 'vault' },
        { title: 'Evendeals', sub: 'regional discount by country (cached 15 min)', tone: 'store' },
        { title: 'Course page price card', tone: 'site' },
        { title: 'Checkout', sub: 'Stripe charges in USD', tone: 'store' },
      ]}
      labels={['', '', '', 'Enrol']}
      note="Saving a price changes the website on the next page view. If an old price still shows, purge that page in Settings → Cache."
    />
  );
}

export function ContentFlow() {
  return (
    <Flow
      title="How Content Migration HTML gets to Zenler"
      steps={[
        { title: 'Edit fields', sub: 'Content Migration tab', tone: 'vault' },
        { title: 'Save', sub: 'stored in the Vault', tone: 'vault' },
        { title: 'Generate / Copy HTML', tone: 'vault' },
        { title: 'Paste into Zenler', sub: 'page or site-wide code, once', tone: 'store' },
        { title: 'Publish', sub: 'later changes go live without re-pasting', tone: 'site' },
      ]}
    />
  );
}

export function WebinarFlow() {
  return (
    <Flow
      title="Webinar life cycle"
      steps={[
        { title: 'New webinar', sub: 'saved as a draft', tone: 'vault' },
        { title: 'Publish', sub: 'public page goes live', tone: 'site' },
        { title: 'Students register', sub: 'Zoom registration + emails', tone: 'store' },
        { title: 'Session runs', tone: 'store' },
        { title: 'Past', sub: 'add the recording', tone: 'vault' },
      ]}
    />
  );
}

export function HealthFlow() {
  return (
    <Flow
      title="How the Health check decides a URL is broken"
      steps={[
        { title: 'Ping URL', sub: 'about once an hour', tone: 'vault' },
        [
          { title: '200 OK', sub: 'green', tone: 'site' },
          { title: '401 / 403 / 429', sub: 'warning, no email', tone: 'neutral' },
          { title: '404 / 5xx / no answer', sub: 'checking again', tone: 'alert' },
        ],
        { title: 'Retry ×2', sub: '1 minute apart', tone: 'vault' },
        { title: 'Broken + 1 email', sub: 'only if all 3 fail', tone: 'alert' },
      ]}
    />
  );
}

export function ConversionFlow() {
  return (
    <Flow
      title="Google Ads offline conversions"
      steps={[
        { title: 'Paid order', sub: 'with a Google click id (gclid)', tone: 'store' },
        { title: 'Waits about 7 hours', sub: 'Google needs time to see the click', tone: 'vault' },
        { title: 'Uploaded to Google Ads', tone: 'site' },
        [
          { title: 'Uploaded', sub: 'done', tone: 'site' },
          { title: 'Failed', sub: 'use Retry', tone: 'alert' },
        ],
      ]}
    />
  );
}

/** Who can see which section. */
export function RolesMap() {
  const roles = ['Admin', 'Assistant / Editor', 'Analyst', 'Tutor', 'Read only'];
  const rows: Array<[string, boolean[]]> = [
    ['Content Migration', [true, true, false, false, true]],
    ['BPP Books', [true, true, false, false, false]],
    ['Courses + Prices', [true, false, false, false, false]],
    ['Tutors', [true, false, false, false, false]],
    ['Webinars', [true, true, false, true, false]],
    ['Payments', [true, true, false, false, false]],
    ['Sales', [true, false, false, false, false]],
    ['Tracking', [true, false, true, false, false]],
    ['Students', [true, false, false, false, false]],
    ['Google Conversions', [true, false, true, false, false]],
    ['Health check', [true, false, true, false, false]],
    ['Settings: Logs, Sitemap', [true, false, true, false, false]],
    ['Settings: Cache, Redirects, Users', [true, false, false, false, false]],
    ['Help', [true, true, true, true, true]],
  ];
  return (
    <figure className="my-6 overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <figcaption className="border-b border-slate-100 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Diagram: who sees which section</figcaption>
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs text-slate-500">
          <tr>
            <th className="px-3 py-2 font-semibold">Section</th>
            {roles.map(role => <th key={role} className="px-3 py-2 text-center font-semibold">{role}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(([section, access]) => (
            <tr key={section}>
              <td className="px-3 py-1.5 font-medium text-slate-800">{section}</td>
              {access.map((yes, i) => (
                <td key={i} className="px-3 py-1.5 text-center">
                  {yes ? <span className="font-bold text-emerald-600" aria-label="yes">✓</span> : <span className="text-slate-300" aria-label="no">–</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
