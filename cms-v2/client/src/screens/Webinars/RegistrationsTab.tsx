import { useCallback, useEffect, useState } from 'react';
import { api, API_BASE } from '../../api/client';
import type { WebinarAdmin, WebinarRegistrationPage, WebinarRegistrationRow } from '../../../../shared/types';
import type { OpenTab } from './index';
import type { ZoomInfo } from './WebinarEditTab';
import { clockText, UK_ZONE, ukDateText, ukReminderText, ukStampText } from './webinarTime';
import { buttonPrimary, buttonSecondary, buttonSmall, ErrorBox, inputClass, Label, Modal, StatCard, StatusPill } from './ui';

type Filter = 'all' | 'new' | 'students';
const PAGE_SIZE = 50;

export default function RegistrationsTab({ id, open }: { id: number | null; open: OpenTab }) {
  if (!id) return <WebinarPicker open={open} />;
  return <Registrations id={id} open={open} />;
}

function WebinarPicker({ open }: { open: OpenTab }) {
  const [webinars, setWebinars] = useState<WebinarAdmin[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ webinars: WebinarAdmin[] }>('/webinars')
      .then(data => setWebinars(data.webinars.filter(w => w.status !== 'draft' || w.registrationCount > 0)))
      .catch(err => setError(err instanceof Error ? err.message : 'Unable to load webinars'));
  }, []);

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <h1 className="text-2xl font-bold text-slate-900">Registrations</h1>
      <p className="text-sm text-[#64748B]">Pick a webinar to see who has signed up.</p>
      <ErrorBox message={error} />
      <div className="divide-y divide-[#E2E8F0] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        {webinars === null ? (
          <div className="px-4 py-8 text-center text-sm text-slate-400">Loading…</div>
        ) : webinars.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-slate-400">No published webinars yet.</div>
        ) : (
          [...webinars]
            .sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime())
            .map(w => (
              <button
                key={w.id}
                type="button"
                onClick={() => open('registrations', w.id)}
                className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left hover:bg-slate-50"
              >
                <div>
                  <div className="font-semibold text-slate-900">{w.title}</div>
                  <div className="text-xs text-[#64748B]">
                    {ukDateText(new Date(w.startsAt))}, {clockText(new Date(w.startsAt), UK_ZONE)} UK
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <StatusPill status={w.displayStatus} />
                  <span className="text-sm font-medium text-slate-700">
                    {w.registrationCount} / {w.seatLimit}
                  </span>
                </div>
              </button>
            ))
        )}
      </div>
    </div>
  );
}

function Registrations({ id, open }: { id: number; open: OpenTab }) {
  const [webinar, setWebinar] = useState<WebinarAdmin | null>(null);
  const [data, setData] = useState<WebinarRegistrationPage | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [modal, setModal] = useState<'email' | 'add' | null>(null);
  const [busyRow, setBusyRow] = useState<number | null>(null);
  const [zoom, setZoom] = useState<ZoomInfo | null>(null);
  const [zoomBusy, setZoomBusy] = useState<string | null>(null);

  const loadZoom = useCallback(() => {
    return api
      .get<ZoomInfo>(`/webinars/${id}/zoom`)
      .then(setZoom)
      .catch(() => setZoom(null));
  }, [id]);

  useEffect(() => {
    void loadZoom();
  }, [loadZoom]);

  /** Registers everyone without a Zoom link, a batch at a time, until done or stuck. No emails are sent. */
  async function registerAllOnZoom() {
    if (!zoom?.withoutLink) return;
    if (!window.confirm(`Register ${zoom.withoutLink} ${zoom.withoutLink === 1 ? 'person' : 'people'} on Zoom? No emails are sent now. Their reminders will carry their own Zoom link.`)) return;
    setError(null);
    setNotice(null);
    let registered = 0;
    let failed = 0;
    try {
      for (;;) {
        setZoomBusy(`Registering on Zoom… ${registered} done`);
        const r = await api.post<{ registered: number; failed: number; remaining: number }>(`/webinars/${id}/zoom-sync`, {});
        registered += r.registered;
        failed = r.failed;
        // Stop when everyone has a link, or when a batch only produced failures (retrying would loop).
        if (r.remaining === 0 || r.registered === 0) break;
      }
      setNotice(
        `${registered} ${registered === 1 ? 'person' : 'people'} registered on Zoom.`
        + (failed ? ` ${failed} failed. Hover over "Failed" in the Zoom column to see why.` : ''),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register people on Zoom');
    } finally {
      setZoomBusy(null);
      await Promise.all([load(), loadZoom()]);
    }
  }

  useEffect(() => {
    api
      .get<WebinarAdmin>(`/webinars/${id}`)
      .then(setWebinar)
      .catch(err => setError(err instanceof Error ? err.message : 'Unable to load the webinar'));
  }, [id]);

  // Wait for typing to pause before searching.
  useEffect(() => {
    const t = window.setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(() => {
    const params = new URLSearchParams({ filter, page: String(page), pageSize: String(PAGE_SIZE) });
    if (query) params.set('search', query);
    return api
      .get<WebinarRegistrationPage>(`/webinars/${id}/registrations?${params}`)
      .then(setData)
      .catch(err => setError(err instanceof Error ? err.message : 'Unable to load registrations'));
  }, [id, filter, page, query]);

  useEffect(() => {
    void load();
  }, [load]);

  async function exportCsv() {
    setError(null);
    try {
      const params = new URLSearchParams({ filter });
      if (query) params.set('search', query);
      const res = await fetch(`${API_BASE}/webinars/${id}/registrations.csv?${params}`, { credentials: 'include' });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `webinar-${webinar?.slug ?? id}-registrations.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    }
  }

  async function resend(row: WebinarRegistrationRow) {
    setBusyRow(row.id);
    setError(null);
    try {
      await api.post(`/webinars/${id}/registrations/${row.id}/resend`, {});
      setNotice(`Confirmation email sent to ${row.email}.`);
      if (row.zoomStatus !== 'registered' && webinar?.zoomMeetingId) await Promise.all([load(), loadZoom()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send');
    } finally {
      setBusyRow(null);
    }
  }

  async function remove(row: WebinarRegistrationRow) {
    if (!window.confirm(`Remove ${row.email} from this webinar? They will not get reminders.`)) return;
    setBusyRow(row.id);
    setError(null);
    try {
      await api.delete(`/webinars/${id}/registrations/${row.id}`);
      setNotice(`${row.email} removed.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove');
    } finally {
      setBusyRow(null);
    }
  }

  const start = webinar ? new Date(webinar.startsAt) : null;
  const stats = data?.stats;
  const filters: Array<{ id: Filter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'new', label: 'New leads' },
    { id: 'students', label: 'Existing students' },
  ];
  const shownFrom = data && data.total > 0 ? (data.page - 1) * data.pageSize + 1 : 0;
  const shownTo = data ? Math.min(data.total, data.page * data.pageSize) : 0;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <button type="button" className="text-sm font-medium text-[#204280] hover:underline" onClick={() => open('edit', id)}>
            ← Back to webinar
          </button>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Registrations</h1>
          {webinar && start ? (
            <p className="mt-1 text-sm text-[#64748B]">
              {webinar.title} · {ukDateText(start)}, {clockText(start, UK_ZONE)} UK
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {webinar?.zoomMeetingId && zoom?.configured && zoom.withoutLink > 0 ? (
            <button type="button" className={buttonSecondary} onClick={registerAllOnZoom} disabled={Boolean(zoomBusy)}>
              {zoomBusy ?? `Register everyone on Zoom (${zoom.withoutLink})`}
            </button>
          ) : null}
          <button type="button" className={buttonSecondary} onClick={exportCsv}>
            Export CSV
          </button>
          <button type="button" className={buttonSecondary} onClick={() => setModal('email')} disabled={!stats?.registered}>
            Email everyone…
          </button>
          <button type="button" className={buttonPrimary} onClick={() => setModal('add')}>
            + Add registrant
          </button>
        </div>
      </div>

      <ErrorBox message={error} />
      {notice ? <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</div> : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Registered"
          value={
            <>
              {stats?.registered ?? '—'}
              {webinar ? <span className="text-base font-medium text-slate-400"> / {webinar.seatLimit}</span> : null}
            </>
          }
        />
        <StatCard label="Existing students" value={stats?.students ?? '—'} />
        <StatCard label="Opted in to marketing" value={stats?.marketing ?? '—'} />
        <StatCard
          label="Reminders"
          value={<span className="text-base">{reminderLine(webinar)}</span>}
        />
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3">
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search name or email"
            className={`${inputClass} w-72`}
          />
          <div className="flex gap-2">
            {filters.map(f => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setFilter(f.id);
                  setPage(1);
                }}
                className={`rounded-full px-3 py-1 text-sm font-medium transition ${
                  filter === f.id ? 'bg-[#204280] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F8FAFC] text-xs uppercase tracking-wide text-[#475569]">
              <tr>
                <th className="px-4 py-3 font-semibold">Name</th>
                <th className="px-4 py-3 font-semibold">Email</th>
                <th className="px-4 py-3 font-semibold">Stage</th>
                <th className="px-4 py-3 font-semibold">Student</th>
                <th className="px-4 py-3 font-semibold">Marketing</th>
                <th className="px-4 py-3 font-semibold">Registered</th>
                {webinar?.zoomMeetingId ? <th className="px-4 py-3 font-semibold">Zoom</th> : null}
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {!data ? (
                <tr>
                  <td colSpan={webinar?.zoomMeetingId ? 8 : 7} className="px-4 py-10 text-center text-slate-400">
                    Loading…
                  </td>
                </tr>
              ) : data.items.length === 0 ? (
                <tr>
                  <td colSpan={webinar?.zoomMeetingId ? 8 : 7} className="px-4 py-10 text-center text-slate-400">
                    No registrations yet.
                  </td>
                </tr>
              ) : (
                data.items.map(r => (
                  <tr key={r.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {[r.firstName, r.lastName].filter(Boolean).join(' ') || '—'}
                      {r.source === 'vault' ? <span className="ml-1.5 text-xs font-normal text-slate-400">added in Vault</span> : null}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{r.email}</td>
                    <td className="px-4 py-3 text-slate-700">{r.stage || '—'}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          r.isStudent ? 'bg-[#E0E7FF] text-[#3730A3]' : 'bg-[#FEF3C7] text-[#92400E]'
                        }`}
                      >
                        {r.isStudent ? 'Student' : 'New lead'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{r.marketingOptIn ? 'Yes' : 'No'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">{ukStampText(r.createdAt)}</td>
                    {webinar?.zoomMeetingId ? (
                      <td className="whitespace-nowrap px-4 py-3">
                        {r.zoomStatus === 'registered' ? (
                          <span className="inline-flex rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-800">Registered</span>
                        ) : r.zoomStatus === 'failed' ? (
                          <span title={r.zoomError ?? ''} className="inline-flex cursor-help rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                            Failed
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">Not yet</span>
                        )}
                      </td>
                    ) : null}
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex gap-2">
                        <button type="button" className={buttonSmall} disabled={busyRow === r.id} onClick={() => resend(r)}>
                          Resend
                        </button>
                        <button type="button" className={`${buttonSmall} text-red-600`} disabled={busyRow === r.id} onClick={() => remove(r)}>
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-[#E2E8F0] px-4 py-3 text-sm text-[#64748B]">
          <span>
            {data && data.total > 0 ? `Showing ${shownFrom}–${shownTo} of ${data.total}` : 'Showing 0 of 0'}
          </span>
          <div className="flex gap-2">
            <button type="button" className={buttonSmall} disabled={!data || data.page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>
              Previous
            </button>
            <button
              type="button"
              className={buttonSmall}
              disabled={!data || data.page >= data.totalPages}
              onClick={() => setPage(p => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {modal === 'email' && webinar ? (
        <EmailModal
          webinar={webinar}
          count={stats?.registered ?? 0}
          onClose={() => setModal(null)}
          onSent={msg => {
            setModal(null);
            setNotice(msg);
          }}
        />
      ) : null}
      {modal === 'add' ? (
        <AddModal
          webinarId={id}
          onClose={() => setModal(null)}
          onAdded={msg => {
            setModal(null);
            setNotice(msg);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

function reminderLine(webinar: WebinarAdmin | null) {
  if (!webinar) return '—';
  if (!webinar.reminder24h && !webinar.reminder1h) return 'Off';
  const start = new Date(webinar.startsAt).getTime();
  return (
    <span className="block space-y-0.5 text-sm font-medium text-slate-700">
      {webinar.reminder24h ? <span className="block">24h: {ukReminderText(new Date(start - 24 * 3_600_000))}</span> : null}
      {webinar.reminder1h ? <span className="block">1h: {ukReminderText(new Date(start - 3_600_000))}</span> : null}
    </span>
  );
}

function EmailModal({
  webinar,
  count,
  onClose,
  onSent,
}: {
  webinar: WebinarAdmin;
  count: number;
  onClose: () => void;
  onSent: (message: string) => void;
}) {
  const [subject, setSubject] = useState(`About "${webinar.title}"`);
  const [message, setMessage] = useState('');
  const [includeJoinLink, setIncludeJoinLink] = useState(Boolean(webinar.joiningUrl));
  const [busy, setBusy] = useState(false);
  const platform = webinar.platform || 'Zoom';
  const isRegistration = /\/register\//i.test(webinar.joiningUrl ?? '');
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!window.confirm(`Send this email to ${count} ${count === 1 ? 'person' : 'people'}?`)) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ sent: number; failed: number }>(`/webinars/${webinar.id}/email`, { subject, message, includeJoinLink });
      onSent(`Email sent to ${result.sent} ${result.sent === 1 ? 'person' : 'people'}${result.failed ? `. ${result.failed} failed.` : '.'}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send');
      setBusy(false);
    }
  }

  return (
    <Modal title="Email everyone" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-[#64748B]">
          Goes to all {count} registrants, starting with a greeting by first name, with the webinar name and time under your message. Leave a blank line between paragraphs.
        </p>
        <ErrorBox message={error} />
        <label className="block">
          <Label>Subject</Label>
          <input className={inputClass} value={subject} onChange={e => setSubject(e.target.value)} />
        </label>
        <label className="block">
          <Label>Message</Label>
          <textarea className={inputClass} rows={7} value={message} onChange={e => setMessage(e.target.value)} />
        </label>
        {webinar.joiningUrl ? (
          <div className="rounded-lg border-2 border-amber-400 bg-amber-50 p-4">
            <label className="flex items-start gap-2.5">
              <input type="checkbox" className="mt-1" checked={includeJoinLink} onChange={e => setIncludeJoinLink(e.target.checked)} />
              <span className="text-sm text-slate-800">
                <span className="font-semibold">
                  {isRegistration ? `Add the ${platform} registration link` : `Add the ${platform} joining link`}
                </span>{' '}
                (recommended). It goes under your message as a highlighted button, taken from the webinar, so there is no need to paste it.
                <span className="mt-1 block break-all font-mono text-xs text-slate-600">{webinar.joiningUrl}</span>
              </span>
            </label>
          </div>
        ) : (
          <div className="rounded-lg border-2 border-amber-400 bg-amber-50 p-4 text-sm text-amber-900">
            This webinar has no {platform} link yet, so none will be added. Add it under <span className="font-semibold">Joining and recording</span> on the Create / Edit tab first.
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className={buttonSecondary} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={buttonPrimary} disabled={busy || !subject.trim() || !message.trim()} onClick={send}>
            {busy ? 'Sending…' : 'Send email'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function AddModal({
  webinarId,
  onClose,
  onAdded,
}: {
  webinarId: number;
  onClose: () => void;
  onAdded: (message: string) => void;
}) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [stage, setStage] = useState('');
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ alreadyRegistered: boolean }>(`/webinars/${webinarId}/registrations`, {
        firstName,
        lastName,
        email,
        stage,
        marketingOptIn,
      });
      onAdded(result.alreadyRegistered ? `${email} was already registered.` : `${email} added. The confirmation email has gone out if it is switched on.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add');
      setBusy(false);
    }
  }

  return (
    <Modal title="Add registrant" onClose={onClose}>
      <div className="space-y-4">
        <ErrorBox message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <Label>First name</Label>
            <input className={inputClass} value={firstName} onChange={e => setFirstName(e.target.value)} />
          </label>
          <label className="block">
            <Label>Last name</Label>
            <input className={inputClass} value={lastName} onChange={e => setLastName(e.target.value)} />
          </label>
        </div>
        <label className="block">
          <Label>Email</Label>
          <input type="email" className={inputClass} value={email} onChange={e => setEmail(e.target.value)} />
        </label>
        <label className="block">
          <Label hint="(optional)">Stage</Label>
          <input className={inputClass} value={stage} onChange={e => setStage(e.target.value)} placeholder="Applied Knowledge" />
        </label>
        <label className="flex items-start gap-2.5 text-sm text-slate-700">
          <input type="checkbox" checked={marketingOptIn} onChange={e => setMarketingOptIn(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#204280]" />
          <span>They agreed to emails about future webinars and offers</span>
        </label>
        <p className="text-xs text-slate-400">Seat limits and closing times don't apply when you add someone here.</p>
        <div className="flex justify-end gap-2">
          <button type="button" className={buttonSecondary} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={buttonPrimary} disabled={busy || !firstName.trim() || !email.trim()} onClick={add}>
            {busy ? 'Adding…' : 'Add registrant'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
