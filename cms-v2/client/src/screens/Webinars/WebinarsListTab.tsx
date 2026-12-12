import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client';
import type { WebinarAdmin, WebinarListSummary } from '../../../../shared/types';
import type { OpenTab } from './index';
import { clockText, UK_ZONE, ukDateText } from './webinarTime';
import { buttonPrimary, buttonSmall, ErrorBox, inputClass, QUALIFICATIONS, SeatBar, StatCard, StatusPill } from './ui';

type Segment = 'upcoming' | 'drafts' | 'past' | 'all';

function endsAt(w: WebinarAdmin): number {
  return new Date(w.startsAt).getTime() + w.durationMinutes * 60_000;
}

function inSegment(w: WebinarAdmin, segment: Segment, now: number): boolean {
  if (segment === 'all') return true;
  if (segment === 'drafts') return w.status === 'draft';
  const ended = endsAt(w) <= now;
  if (segment === 'upcoming') return w.status === 'published' && !ended;
  return w.status !== 'draft' && (ended || w.status === 'cancelled');
}

export default function WebinarsListTab({ open }: { open: OpenTab }) {
  const [webinars, setWebinars] = useState<WebinarAdmin[]>([]);
  const [summary, setSummary] = useState<WebinarListSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [segment, setSegment] = useState<Segment>('upcoming');
  const [search, setSearch] = useState('');
  const [qualification, setQualification] = useState('');

  useEffect(() => {
    let alive = true;
    api
      .get<{ webinars: WebinarAdmin[]; summary: WebinarListSummary }>('/webinars')
      .then(data => {
        if (!alive) return;
        setWebinars(data.webinars);
        setSummary(data.summary);
      })
      .catch(err => alive && setError(err instanceof Error ? err.message : 'Unable to load webinars'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const now = Date.now();
  const counts = useMemo(() => {
    const c: Record<Segment, number> = { upcoming: 0, drafts: 0, past: 0, all: webinars.length };
    for (const w of webinars) {
      if (inSegment(w, 'upcoming', now)) c.upcoming += 1;
      if (inSegment(w, 'drafts', now)) c.drafts += 1;
      if (inSegment(w, 'past', now)) c.past += 1;
    }
    return c;
    // `now` only matters at load time for the counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webinars]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = webinars.filter(w => {
      if (!inSegment(w, segment, now)) return false;
      if (qualification && w.qualification !== qualification) return false;
      if (!q) return true;
      return w.title.toLowerCase().includes(q) || (w.hostName ?? '').toLowerCase().includes(q);
    });
    // Upcoming and drafts read soonest first. Past and All read newest first.
    const asc = segment === 'upcoming' || segment === 'drafts';
    return list.sort((a, b) => (asc ? 1 : -1) * (new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webinars, segment, search, qualification]);

  const segments: Array<{ id: Segment; label: string }> = [
    { id: 'upcoming', label: 'Upcoming' },
    { id: 'drafts', label: 'Drafts' },
    { id: 'past', label: 'Past' },
    { id: 'all', label: 'All' },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Webinars</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Create sessions, set the date and time, and publish them to the website's webinars page.
          </p>
        </div>
        <button type="button" className={buttonPrimary} onClick={() => open('edit', null)}>
          + New webinar
        </button>
      </div>

      <ErrorBox message={error} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Upcoming" value={summary?.upcoming ?? '—'} />
        <StatCard label="Drafts" value={summary?.drafts ?? '—'} />
        <StatCard label="Registrations (upcoming)" value={summary?.upcomingRegistrations ?? '—'} />
        <StatCard label="Recordings published" value={summary?.recordingsPublished ?? '—'} />
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3">
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            {segments.map(s => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSegment(s.id)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  segment === s.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {s.label} <span className="ml-1 text-xs text-slate-400">{counts[s.id]}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by title or host"
              className={`${inputClass} w-64`}
            />
            <select value={qualification} onChange={e => setQualification(e.target.value)} className={`${inputClass} w-48`}>
              <option value="">All qualifications</option>
              {QUALIFICATIONS.map(q => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F8FAFC] text-xs uppercase tracking-wide text-[#475569]">
              <tr>
                <th className="px-4 py-3 font-semibold">Date &amp; time (UK)</th>
                <th className="px-4 py-3 font-semibold">Webinar</th>
                <th className="px-4 py-3 font-semibold">Host</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Registrations</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Loading…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Nothing here yet.
                  </td>
                </tr>
              ) : (
                rows.map(w => {
                  const start = new Date(w.startsAt);
                  return (
                    <tr key={w.id} className="hover:bg-slate-50/60">
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="font-semibold text-slate-900">{ukDateText(start)}</div>
                        <div className="text-xs text-[#64748B]">
                          {clockText(start, UK_ZONE)} · {w.durationMinutes} min
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          className="text-left font-semibold text-slate-900 hover:text-[#204280]"
                          onClick={() => open('edit', w.id)}
                        >
                          {w.title}
                        </button>
                        <div className="text-xs text-[#64748B]">
                          {w.qualification}
                          {w.topic ? ` · ${w.topic}` : ''}
                          {w.hidden ? ' · link only' : ''}
                          {w.featured ? ' · featured' : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{w.hostName || '—'}</td>
                      <td className="px-4 py-3">
                        <StatusPill status={w.displayStatus} />
                      </td>
                      <td className="px-4 py-3">
                        <SeatBar count={w.registrationCount} limit={w.seatLimit} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex gap-2">
                          <button type="button" className={buttonSmall} onClick={() => open('edit', w.id)}>
                            Edit
                          </button>
                          <button type="button" className={buttonSmall} onClick={() => open('registrations', w.id)}>
                            Registrations
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
