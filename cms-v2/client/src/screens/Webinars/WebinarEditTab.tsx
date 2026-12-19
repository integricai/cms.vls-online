import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getCurrentUser } from '../../api/client';
import type { WebinarAdmin, WebinarInput, WebinarRegistrationCloses } from '../../../../shared/types';
import type { OpenTab } from './index';
import {
  AUDIENCE_ZONES,
  audienceTime,
  clockText,
  publicSiteUrl,
  slugify,
  TIMEZONES,
  UK_ZONE,
  ukMonthDay,
  ukShortDate,
  zonedInstant,
} from './webinarTime';
import {
  buttonPrimary,
  buttonSecondary,
  Card,
  ErrorBox,
  inputClass,
  Label,
  QUALIFICATIONS,
  StatusPill,
} from './ui';

/** Tutor profiles are an admin-only page, so others get plain text instead of a dead link. */
function TutorsLink({ className }: { className: string }) {
  if (getCurrentUser()?.role !== 'admin') return <>Tutors (ask an admin)</>;
  return <Link to="/tutors" className={className}>Tutors</Link>;
}

type Host = { id: number; name: string; photoUrl: string | null; hasBio: boolean };
export type ZoomInfo = {
  configured: boolean;
  meetingId: string | null;
  meeting: { topic: string; startTime: string | null } | null;
  error: string | null;
  withoutLink: number;
};
type Action = 'draft' | 'publish' | 'save';

const PLATFORMS = ['Zoom', 'Microsoft Teams', 'Google Meet', 'YouTube Live'];
const DURATIONS = [45, 60, 75, 90];
const CLOSES: Array<{ value: WebinarRegistrationCloses; label: string }> = [
  { value: 'start', label: 'When the webinar starts' },
  { value: '1h', label: '1 hour before' },
  { value: '24h', label: '24 hours before' },
];

function emptyWebinar(): WebinarInput {
  return {
    slug: '',
    title: '',
    qualification: 'ACCA',
    topic: null,
    summary: '',
    date: '',
    startTime: '19:00',
    durationMinutes: 60,
    timezone: UK_ZONE,
    tutorId: null,
    hostName: null,
    platform: 'Zoom',
    joiningUrl: null,
    zoomMeetingId: null,
    recordingUrl: null,
    courseName: null,
    courseUrl: null,
    seatLimit: 300,
    registrationCloses: 'start',
    sendConfirmation: true,
    reminder24h: true,
    reminder1h: true,
    emailRecording: true,
    learningPoints: [''],
    agenda: [{ time: '', item: '' }],
    featured: false,
    hidden: false,
  };
}

function toInput(w: WebinarAdmin): WebinarInput {
  const {
    slug, title, qualification, topic, summary, date, startTime, durationMinutes, timezone, tutorId, hostName,
    platform, joiningUrl, zoomMeetingId, recordingUrl, courseName, courseUrl, seatLimit, registrationCloses, sendConfirmation,
    reminder24h, reminder1h, emailRecording, learningPoints, agenda, featured, hidden,
  } = w;
  return {
    slug, title, qualification, topic, summary, date, startTime, durationMinutes, timezone, tutorId, hostName,
    platform, joiningUrl, zoomMeetingId, recordingUrl, courseName, courseUrl, seatLimit, registrationCloses, sendConfirmation,
    reminder24h, reminder1h, emailRecording,
    learningPoints: learningPoints.length ? learningPoints : [''],
    agenda: agenda.length ? agenda : [{ time: '', item: '' }],
    featured, hidden,
  };
}

/** Empty strings become null, and blank list rows are dropped before saving. */
function cleaned(form: WebinarInput): WebinarInput {
  const opt = (v: string | null) => (v && v.trim() ? v.trim() : null);
  return {
    ...form,
    topic: opt(form.topic),
    hostName: opt(form.hostName),
    joiningUrl: opt(form.joiningUrl),
    zoomMeetingId: form.platform === 'Zoom' ? opt(form.zoomMeetingId) : null,
    recordingUrl: opt(form.recordingUrl),
    courseName: opt(form.courseName),
    courseUrl: opt(form.courseUrl),
    learningPoints: form.learningPoints.map(p => p.trim()).filter(Boolean),
    agenda: form.agenda.map(a => ({ time: a.time.trim(), item: a.item.trim() })).filter(a => a.item),
  };
}

export default function WebinarEditTab({ id, open }: { id: number | null; open: OpenTab }) {
  const [form, setForm] = useState<WebinarInput>(emptyWebinar);
  const [saved, setSaved] = useState<WebinarAdmin | null>(null);
  const [hosts, setHosts] = useState<Host[]>([]);
  const [loading, setLoading] = useState(Boolean(id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    // A new webinar reopens under its id after the first save. Carry the message across.
    const carried = sessionStorage.getItem('webinar-notice');
    if (!carried) return;
    sessionStorage.removeItem('webinar-notice');
    setNotice(carried);
  }, []);
  const [slugTouched, setSlugTouched] = useState(Boolean(id));

  useEffect(() => {
    api.get<Host[]>('/webinars/hosts').then(setHosts).catch(() => setHosts([]));
  }, []);

  const [zoom, setZoom] = useState<ZoomInfo | null>(null);
  useEffect(() => {
    if (!saved) return;
    let alive = true;
    api
      .get<ZoomInfo>(`/webinars/${saved.id}/zoom`)
      .then(z => alive && setZoom(z))
      .catch(() => alive && setZoom(null));
    return () => {
      alive = false;
    };
  }, [saved?.id, saved?.zoomMeetingId]);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    api
      .get<WebinarAdmin>(`/webinars/${id}`)
      .then(w => {
        if (!alive) return;
        setSaved(w);
        setForm(toInput(w));
      })
      .catch(err => alive && setError(err instanceof Error ? err.message : 'Unable to load the webinar'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [id]);

  function set<K extends keyof WebinarInput>(key: K, value: WebinarInput[K]) {
    setForm(prev => ({ ...prev, [key]: value }));
    setNotice(null);
  }

  function setTitle(title: string) {
    setForm(prev => ({ ...prev, title, slug: slugTouched ? prev.slug : slugify(title) }));
    setNotice(null);
  }

  const instant = useMemo(() => zonedInstant(form.date, form.startTime, form.timezone), [form.date, form.startTime, form.timezone]);
  const selectedHost = hosts.find(h => h.id === form.tutorId) ?? null;
  const hostLabel = form.hostName?.trim() || selectedHost?.name || '';

  async function save(action: Action) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const body = { webinar: cleaned(form), action };
      const result = saved
        ? await api.put<WebinarAdmin>(`/webinars/${saved.id}`, body)
        : await api.post<WebinarAdmin>('/webinars', body);
      const zoomLinked = Boolean(result.zoomMeetingId) && result.zoomMeetingId !== saved?.zoomMeetingId;
      setSaved(result);
      setForm(toInput(result));
      setSlugTouched(true);
      const zoomNote = zoomLinked
        ? result.registrationCount > 0
          ? ` Zoom meeting linked. ${result.registrationCount} people signed up before this. Open Registrations and click "Register everyone on Zoom" to give them their own links.`
          : ' Zoom meeting linked. New sign-ups are registered on Zoom automatically.'
        : '';
      const message =
        action === 'publish'
          ? saved?.status === 'published'
            ? 'Updated. The website shows the change within a minute.'
            : 'Published. It appears on the website within a minute.'
          : action === 'draft' && saved?.status === 'published'
            ? 'Unpublished. The page is no longer on the website.'
            : 'Saved.';
      setNotice(message + zoomNote);
      if (!saved) {
        sessionStorage.setItem('webinar-notice', message);
        open('edit', result.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save');
    } finally {
      setBusy(false);
    }
  }

  async function cancelWebinar() {
    if (!saved) return;
    if (!window.confirm(`Cancel "${saved.title}"? The page will say it is cancelled and registration closes. Registrants are not emailed automatically.`)) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<WebinarAdmin>(`/webinars/${saved.id}/cancel`, {});
      setSaved(result);
      setNotice('Webinar cancelled. Use "Email everyone…" on the Registrations tab to let people know.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel');
    } finally {
      setBusy(false);
    }
  }

  async function deleteDraft() {
    if (!saved) return;
    if (!window.confirm(`Delete the draft "${saved.title}"? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await api.delete(`/webinars/${saved.id}`);
      open('list');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete');
      setBusy(false);
    }
  }

  if (loading) return <div className="p-6 text-sm text-slate-400">Loading…</div>;

  const isPublished = saved?.status === 'published';
  const isCancelled = saved?.status === 'cancelled';
  const pageUrl = `${publicSiteUrl()}/webinars/${form.slug}`;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <button type="button" className="text-sm font-medium text-[#204280] hover:underline" onClick={() => open('list')}>
            ← All webinars
          </button>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900">{saved ? 'Edit webinar' : 'New webinar'}</h1>
            <StatusPill status={saved?.displayStatus ?? 'Draft'} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {isPublished ? (
            <button type="button" className={buttonSecondary} disabled={busy} onClick={() => save('draft')}>
              Unpublish
            </button>
          ) : (
            <button type="button" className={buttonSecondary} disabled={busy} onClick={() => save(saved ? 'save' : 'draft')}>
              Save draft
            </button>
          )}
          <button type="button" className={buttonPrimary} disabled={busy} onClick={() => save('publish')}>
            {isPublished ? 'Update' : isCancelled ? 'Republish' : 'Publish'}
          </button>
        </div>
      </div>

      <ErrorBox message={error} />
      {notice ? <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</div> : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card title="Basics">
            <div className="space-y-4">
              <label className="block">
                <Label>Title</Label>
                <input className={inputClass} value={form.title} onChange={e => setTitle(e.target.value)} placeholder="How to pass FA1 first time" />
              </label>
              <div className="grid gap-4 sm:grid-cols-3">
                <label className="block">
                  <Label>Qualification</Label>
                  <select className={inputClass} value={form.qualification} onChange={e => set('qualification', e.target.value)}>
                    {QUALIFICATIONS.map(q => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <Label>Paper / topic</Label>
                  <input className={inputClass} value={form.topic ?? ''} onChange={e => set('topic', e.target.value)} placeholder="FA1" />
                </label>
                <label className="block">
                  <Label>Host</Label>
                  <select
                    className={inputClass}
                    value={form.tutorId ?? ''}
                    onChange={e => set('tutorId', e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">No tutor profile</option>
                    {hosts.map(h => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                  <span className="mt-1 block text-xs text-slate-500">
                    Name, bio and photo come from the tutor's profile in{' '}
                    <TutorsLink className="font-medium text-[#204280] underline" />.
                  </span>
                </label>
              </div>
              <label className="block">
                <Label hint={selectedHost ? '(optional, overrides the tutor name)' : '(shown when no tutor is picked)'}>Host name on the page</Label>
                <input
                  className={inputClass}
                  value={form.hostName ?? ''}
                  onChange={e => set('hostName', e.target.value)}
                  placeholder={selectedHost?.name ?? 'Syed Ali'}
                />
                {selectedHost && !selectedHost.hasBio ? (
                  <span className="mt-1 block text-xs text-amber-700">This tutor has no bio yet. Add one in <TutorsLink className="font-semibold underline" /> so the page can show it.</span>
                ) : null}
              </label>
              <label className="block">
                <Label>Page URL</Label>
                <div className="flex overflow-hidden rounded-lg border border-[#CBD5E1] focus-within:border-[#204280] focus-within:ring-2 focus-within:ring-[#204280]/15">
                  <span className="flex items-center bg-slate-50 px-3 text-sm text-slate-500">vls-online.com/webinars/</span>
                  <input
                    className="min-w-0 flex-1 px-3 py-2 text-sm outline-none"
                    value={form.slug}
                    onChange={e => {
                      setSlugTouched(true);
                      set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'));
                    }}
                    placeholder="how-to-pass-fa1"
                  />
                </div>
                {isPublished ? <span className="mt-1 block text-xs text-amber-700">Changing the URL of a published webinar breaks links already shared.</span> : null}
              </label>
              <label className="block">
                <Label hint="(shown on the webinars list)">Short summary</Label>
                <textarea className={inputClass} rows={3} value={form.summary} onChange={e => set('summary', e.target.value)} />
              </label>
            </div>
          </Card>

          <Card title="Date and time">
            <div className="grid gap-4 sm:grid-cols-4">
              <label className="block">
                <Label>Date</Label>
                <input type="date" className={inputClass} value={form.date} onChange={e => set('date', e.target.value)} />
              </label>
              <label className="block">
                <Label>Start time</Label>
                <input type="time" className={inputClass} value={form.startTime} onChange={e => set('startTime', e.target.value)} />
              </label>
              <label className="block">
                <Label>Duration</Label>
                <select className={inputClass} value={form.durationMinutes} onChange={e => set('durationMinutes', Number(e.target.value))}>
                  {(DURATIONS.includes(form.durationMinutes) ? DURATIONS : [...DURATIONS, form.durationMinutes]).map(d => (
                    <option key={d} value={d}>
                      {d} min
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <Label>Timezone</Label>
                <select className={inputClass} value={form.timezone} onChange={e => set('timezone', e.target.value)}>
                  {(TIMEZONES.includes(form.timezone) ? TIMEZONES : [...TIMEZONES, form.timezone]).map(z => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-4 rounded-lg bg-[#F8FAFC] p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Students will see</div>
              {instant ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {AUDIENCE_ZONES.map(z => (
                    <span key={z.zone} className="rounded-full border border-[#E2E8F0] bg-white px-3 py-1 text-sm text-slate-700">
                      <span className="font-semibold">{z.label}</span> {audienceTime(instant, z.zone)}
                    </span>
                  ))}
                </div>
              ) : (
                <div className="mt-2 text-sm text-slate-400">Pick a date and start time.</div>
              )}
            </div>
          </Card>

          <Card title="Joining and recording">
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
                <label className="block">
                  <Label>Platform</Label>
                  <select className={inputClass} value={form.platform} onChange={e => set('platform', e.target.value)}>
                    {(PLATFORMS.includes(form.platform) ? PLATFORMS : [...PLATFORMS, form.platform]).map(p => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
                {form.platform === 'Zoom' ? (
                  <label className="block">
                    <Label hint="(the number on the meeting's page in Zoom)">Zoom meeting ID</Label>
                    <input
                      className={inputClass}
                      value={form.zoomMeetingId ?? ''}
                      onChange={e => set('zoomMeetingId', e.target.value)}
                      placeholder="845 7872 7027"
                      inputMode="numeric"
                    />
                  </label>
                ) : null}
              </div>
              {form.platform === 'Zoom' ? <ZoomStatus form={form} saved={saved} zoom={zoom} /> : null}
              <label className="block">
                <Label hint={form.platform === 'Zoom' && form.zoomMeetingId ? '(backup only: used if Zoom registration fails)' : '(emailed only, never shown on the page)'}>
                  {form.platform} registration or joining link
                </Label>
                <input className={inputClass} value={form.joiningUrl ?? ''} onChange={e => set('joiningUrl', e.target.value)} placeholder="https://zoom.us/meeting/register/…" />
              </label>
              {form.platform === 'Zoom' && form.zoomMeetingId ? null : (
              <div className="rounded-lg border-2 border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
                <span className="font-semibold">Students must register on {form.platform} too.</span>{' '}
                Paste the {form.platform} registration link here once. The confirmation, both reminders and every "Email everyone" message add it for you as a highlighted "Register on {form.platform}" button.
                {form.joiningUrl && !/\/register\//i.test(form.joiningUrl) ? (
                  <span className="mt-1 block">This looks like a direct joining link, not a registration link. Emails will say "Join on {form.platform}" instead.</span>
                ) : null}
                {form.platform === 'Zoom' ? (
                  <span className="mt-1 block">Or add the Zoom meeting ID above, and the Vault registers everyone on Zoom for you.</span>
                ) : null}
              </div>
              )}
              <label className="block">
                <Label hint='(add after the session to list it under "Watch on demand")'>Recording link</Label>
                <input className={inputClass} value={form.recordingUrl ?? ''} onChange={e => set('recordingUrl', e.target.value)} placeholder="https://…" />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <Label hint="(optional)">Related course name</Label>
                  <input className={inputClass} value={form.courseName ?? ''} onChange={e => set('courseName', e.target.value)} placeholder="ACCA FA1 course" />
                </label>
                <label className="block">
                  <Label hint="(a /path or https:// link)">Related course link</Label>
                  <input className={inputClass} value={form.courseUrl ?? ''} onChange={e => set('courseUrl', e.target.value)} placeholder="/courses/acca-fa1" />
                </label>
              </div>
            </div>
          </Card>

          <Card title="Registration and emails">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <Label>Seat limit</Label>
                <input
                  type="number"
                  min={1}
                  className={inputClass}
                  value={form.seatLimit}
                  onChange={e => set('seatLimit', Math.max(0, Number(e.target.value) || 0))}
                />
              </label>
              <label className="block">
                <Label>Registration closes</Label>
                <select className={inputClass} value={form.registrationCloses} onChange={e => set('registrationCloses', e.target.value as WebinarRegistrationCloses)}>
                  {CLOSES.map(c => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-4 space-y-2.5">
              <Check checked={form.sendConfirmation} onChange={v => set('sendConfirmation', v)} label="Send a confirmation email with the registration / joining link" />
              <Check checked={form.reminder24h} onChange={v => set('reminder24h', v)} label="Send a reminder 24 hours before" />
              <Check checked={form.reminder1h} onChange={v => set('reminder1h', v)} label="Send a reminder 1 hour before" />
              <Check checked={form.emailRecording} onChange={v => set('emailRecording', v)} label="Email the recording when it is added" />
            </div>
          </Card>

          <Card
            title="What you'll learn"
            actions={
              <button type="button" className="text-sm font-semibold text-[#204280] hover:underline" onClick={() => set('learningPoints', [...form.learningPoints, ''])}>
                + Add point
              </button>
            }
          >
            <div className="space-y-2">
              {form.learningPoints.map((point, i) => (
                <div key={i} className="flex gap-2">
                  <input
                    className={inputClass}
                    value={point}
                    onChange={e => set('learningPoints', form.learningPoints.map((p, j) => (j === i ? e.target.value : p)))}
                    placeholder="The three question types that cost the most marks"
                  />
                  <RemoveButton onClick={() => set('learningPoints', form.learningPoints.filter((_, j) => j !== i))} />
                </div>
              ))}
            </div>
          </Card>

          <Card
            title="Agenda"
            actions={
              <button type="button" className="text-sm font-semibold text-[#204280] hover:underline" onClick={() => set('agenda', [...form.agenda, { time: '', item: '' }])}>
                + Add item
              </button>
            }
          >
            <div className="space-y-2">
              {form.agenda.map((row, i) => (
                <div key={i} className="grid grid-cols-[110px_minmax(0,1fr)_auto] gap-2">
                  <input
                    className={inputClass}
                    value={row.time}
                    onChange={e => set('agenda', form.agenda.map((a, j) => (j === i ? { ...a, time: e.target.value } : a)))}
                    placeholder="7:00 pm"
                  />
                  <input
                    className={inputClass}
                    value={row.item}
                    onChange={e => set('agenda', form.agenda.map((a, j) => (j === i ? { ...a, item: e.target.value } : a)))}
                    placeholder="Welcome and how the exam is marked"
                  />
                  <RemoveButton onClick={() => set('agenda', form.agenda.filter((_, j) => j !== i))} />
                </div>
              ))}
            </div>
          </Card>
        </div>

        <aside className="space-y-6">
          <Card title="Preview on the website">
            <div className="rounded-xl border border-[#E2E8F0] p-4" style={{ fontFamily: 'Poppins, ui-sans-serif, system-ui, sans-serif' }}>
              <div className="flex gap-3">
                <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-lg bg-[#F2F6FF] text-[#204280]">
                  {instant ? (
                    <>
                      <span className="text-[10px] font-semibold uppercase">{ukMonthDay(instant).month}</span>
                      <span className="text-xl font-bold leading-none">{ukMonthDay(instant).day}</span>
                    </>
                  ) : (
                    <span className="text-xs">—</span>
                  )}
                </div>
                <div className="min-w-0">
                  <span className="inline-block rounded bg-[#F2F6FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#204280]">
                    {form.qualification}
                    {form.topic ? ` · ${form.topic}` : ''}
                  </span>
                  <div className="mt-1 font-semibold leading-snug text-slate-900">{form.title || 'Webinar title'}</div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {instant ? `${ukShortDate(instant)} · ${clockText(instant, UK_ZONE)}` : 'Date to be set'}
                    {hostLabel ? ` · ${hostLabel}` : ''}
                  </div>
                </div>
              </div>
              {form.summary ? <p className="mt-3 line-clamp-3 text-xs text-slate-600">{form.summary}</p> : null}
            </div>
            {saved && saved.status !== 'draft' && form.slug ? (
              <a href={pageUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-semibold text-[#204280] hover:underline">
                Open the public page →
              </a>
            ) : (
              <p className="mt-3 text-xs text-slate-400">The public page goes live when you publish.</p>
            )}
          </Card>

          <Card title="Visibility">
            <div className="space-y-2.5">
              <Check checked={form.featured} onChange={v => set('featured', v)} label={'Feature as "Next live session" on the hub'} />
              <Check checked={form.hidden} onChange={v => set('hidden', v)} label="Hide from the list (link only)" />
            </div>
          </Card>

          <Card title="Registrations">
            {saved ? (
              <>
                <div className="text-sm text-slate-700">
                  <span className="text-2xl font-bold text-slate-900">{saved.registrationCount}</span> of {saved.seatLimit} seats
                </div>
                <button type="button" className="mt-2 text-sm font-semibold text-[#204280] hover:underline" onClick={() => open('registrations', saved.id)}>
                  View registrations →
                </button>
              </>
            ) : (
              <p className="text-sm text-slate-400">Save the webinar to take registrations.</p>
            )}
          </Card>

          {saved && saved.status === 'draft' ? (
            <button
              type="button"
              disabled={busy}
              onClick={deleteDraft}
              className="w-full rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              Delete draft…
            </button>
          ) : null}
          {saved && saved.status === 'published' ? (
            <button
              type="button"
              disabled={busy}
              onClick={cancelWebinar}
              className="w-full rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              Cancel webinar…
            </button>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-700">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#204280]" />
      <span>{label}</span>
    </label>
  );
}

function RemoveButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="shrink-0 rounded-lg px-2 text-slate-400 hover:bg-slate-100 hover:text-red-600" aria-label="Remove">
      ✕
    </button>
  );
}

/** What the Zoom meeting ID does, and whether the linked meeting checks out. */
function ZoomStatus({ form, saved, zoom }: { form: WebinarInput; saved: WebinarAdmin | null; zoom: ZoomInfo | null }) {
  const typed = (form.zoomMeetingId ?? '').replace(/[\s-]/g, '');
  const savedId = saved?.zoomMeetingId ?? null;
  if (!typed) return null;
  if (zoom && !zoom.configured) {
    return (
      <div className="rounded-lg border-2 border-red-300 bg-red-50 p-3 text-sm text-red-800">
        Zoom isn't connected on the server yet (ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID and ZOOM_CLIENT_SECRET), so the meeting ID can't be saved.
      </div>
    );
  }
  if (typed !== savedId) {
    return (
      <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] p-3 text-sm text-[#1E3A8A]">
        When you save, the Vault checks this meeting with Zoom, sets it to approve sign-ups automatically, and turns off Zoom's own confirmation email.
        {savedId ? ' Changing the meeting clears the old personal links, so register everyone again afterwards.' : ''}
      </div>
    );
  }
  return (
    <div className="rounded-lg border-2 border-green-300 bg-green-50 p-3 text-sm text-green-900">
      <span className="font-semibold">Automatic Zoom registration is on.</span>{' '}
      {zoom?.meeting ? <>Linked to “{zoom.meeting.topic}”. </> : null}
      Everyone who signs up is registered on Zoom and gets their own joining link in the confirmation and reminder emails.
      {zoom?.error ? <span className="mt-1 block font-semibold text-red-700">Zoom check failed: {zoom.error}</span> : null}
      {zoom && zoom.withoutLink > 0 ? (
        <span className="mt-1 block">
          {zoom.withoutLink} {zoom.withoutLink === 1 ? 'person has' : 'people have'} no Zoom link yet. Use “Register everyone on Zoom” on the Registrations tab.
        </span>
      ) : null}
    </div>
  );
}
