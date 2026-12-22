import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api/client';
import {
  normalizeRedirectInput,
  parseRedirectCsv,
  redirectListLabel,
  redirectState,
  redirectStateLabel,
  redirectTemplateCsv,
  REDIRECT_CSV_HEADER,
  type RedirectCsvRow,
  type RedirectEnvironment,
  type RedirectEnvironmentInfo,
  type RedirectPublishTarget,
  type RedirectState,
  type RedirectStatusCode,
  type SiteRedirect,
} from '../../../../shared/redirects';

type FormState = {
  sourcePath: string;
  targetUrl: string;
  statusCode: RedirectStatusCode;
  preserveQuery: boolean;
  publish: RedirectPublishTarget;
};

const EMPTY_FORM: FormState = {
  sourcePath: '',
  targetUrl: '',
  statusCode: 301,
  preserveQuery: true,
  publish: 'none',
};

const STATE_STYLES: Record<RedirectState, string> = {
  production: 'bg-emerald-600 text-white hover:bg-emerald-700',
  staging: 'bg-amber-500 text-white hover:bg-amber-600',
  off: 'bg-red-600 text-white hover:bg-red-700',
};

const STATE_FILTERS: Array<{ id: RedirectState | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'production', label: 'Published' },
  { id: 'staging', label: 'Staging' },
  { id: 'off', label: 'Disabled / not published' },
];

const PAGE_SIZES = [25, 50, 100, 250];
const MAIN_LIST = '__main__';

function downloadCsv(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
}

export default function Redirects() {
  const [environments, setEnvironments] = useState<RedirectEnvironmentInfo[]>([]);
  const [redirects, setRedirects] = useState<SiteRedirect[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formError, setFormError] = useState('');

  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<RedirectState | 'all'>('all');
  const [listFilter, setListFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [menuId, setMenuId] = useState<number | null>(null);

  const [upload, setUpload] = useState<{ name: string; rows: RedirectCsvRow[] } | null>(null);
  const [uploadPublish, setUploadPublish] = useState<RedirectPublishTarget>('none');
  const fileInput = useRef<HTMLInputElement>(null);

  const hosts = useMemo(() => environments.map(item => item.host), [environments]);
  const hostFor = (id: RedirectEnvironment) => environments.find(item => item.id === id)?.host ?? '';
  const notConfigured = environments.filter(item => !item.configured);
  const production = environments.find(item => item.id === 'production');
  const extraLists = production?.extraLists ?? [];

  async function load() {
    try {
      const data = await api.get<{ environments: RedirectEnvironmentInfo[]; redirects: SiteRedirect[] }>('/redirects');
      setEnvironments(data.environments);
      setRedirects(data.redirects);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load redirects.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (menuId === null) return;
    const close = () => setMenuId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuId]);

  async function run(work: () => Promise<string | void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const done = await work();
      if (done) setMessage(done);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      await load();
      setBusy(false);
    }
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setFormError('');
  }

  function startEdit(row: SiteRedirect) {
    setEditingId(row.id);
    setForm({
      sourcePath: row.sourcePath,
      targetUrl: row.targetUrl,
      statusCode: row.statusCode,
      preserveQuery: row.preserveQuery,
      publish: 'none',
    });
    setFormError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function submitForm() {
    setFormError('');
    try {
      normalizeRedirectInput(form, hosts);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Check the redirect.');
      return;
    }
    void run(async () => {
      if (editingId) {
        await api.put(`/redirects/${editingId}`, form);
        resetForm();
        return 'Redirect saved. Live copies on Cloudflare were updated.';
      }
      await api.post('/redirects', form);
      resetForm();
      return form.publish === 'none'
        ? 'Redirect added. Publish it to staging or production from its status button.'
        : `Redirect added and published to ${form.publish}.`;
    });
  }

  function publishIds(ids: number[], environment: RedirectEnvironment) {
    if (environment === 'production'
      && !window.confirm(`Publish ${ids.length} redirect(s) to production (${hostFor('production')})? Staging is updated too.`)) return;
    void run(async () => {
      await api.post('/redirects/publish', { ids, environment });
      setSelected(new Set());
      return `Published ${ids.length} redirect(s) to ${environment}.`;
    });
  }

  function changeStatus(ids: number[], action: 'unpublish-production' | 'disable') {
    const text = action === 'disable'
      ? `Disable ${ids.length} redirect(s)? They are removed from staging and production.`
      : `Remove ${ids.length} redirect(s) from production? Staging keeps them.`;
    if (!window.confirm(text)) return;
    void run(async () => {
      await api.post('/redirects/status', { ids, action });
      setSelected(new Set());
      return action === 'disable' ? 'Disabled.' : 'Removed from production.';
    });
  }

  function remove(row: SiteRedirect) {
    if (!window.confirm(`Delete the redirect for ${row.sourcePath}? It is removed from Cloudflare too.`)) return;
    void run(async () => {
      await api.delete(`/redirects/${row.id}`);
      if (editingId === row.id) resetForm();
      return 'Redirect deleted.';
    });
  }

  function importFromCloudflare() {
    if (!window.confirm('Copy every redirect already in the Cloudflare lists into this table?')) return;
    void run(async () => {
      type Result = { created: number; updated: number; skipped: number; lists?: Record<string, number> };
      const data = await api.post<Record<RedirectEnvironment, Result>>('/redirects/import', {});
      return (['production', 'staging'] as RedirectEnvironment[])
        .map(id => {
          const lists = Object.entries(data[id].lists ?? {});
          const split = lists.length > 1 ? ` (${lists.map(([name, count]) => `${count} from ${redirectListLabel(name)}`).join(', ')})` : '';
          return `${id === 'production' ? 'Production' : 'Staging'}: ${data[id].created} new, ${data[id].updated} matched${split}${data[id].skipped ? `, ${data[id].skipped} skipped (other host or rule)` : ''}.`;
        })
        .join(' ');
    });
  }

  async function readFile(file: File) {
    const text = await file.text();
    setUpload({ name: file.name, rows: parseRedirectCsv(text, hosts) });
    setUploadPublish('none');
    if (fileInput.current) fileInput.current.value = '';
  }

  function submitUpload() {
    if (!upload) return;
    const rows = upload.rows.flatMap(row => (row.input ? [row.input] : []));
    if (uploadPublish === 'production'
      && !window.confirm(`Upload ${rows.length} redirect(s) and publish them to production?`)) return;
    void run(async () => {
      const data = await api.post<{ saved: number; created: number; updated: number }>('/redirects/bulk', { rows, publish: uploadPublish });
      setUpload(null);
      const where = uploadPublish === 'none' ? 'not published yet' : `published to ${uploadPublish}`;
      return `Uploaded ${data.saved} redirect(s): ${data.created} new, ${data.updated} replaced; ${where}.`;
    });
  }

  function downloadAll() {
    const lines = [REDIRECT_CSV_HEADER.join(',')].concat(
      redirects.map(row => [row.sourcePath, row.targetUrl, String(row.statusCode), row.preserveQuery ? 'yes' : 'no'].map(csvCell).join(',')),
    );
    downloadCsv(`redirects-${new Date().toISOString().slice(0, 10)}.csv`, `${lines.join('\r\n')}\r\n`);
  }

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return redirects.filter(row =>
      (stateFilter === 'all' || redirectState(row) === stateFilter)
      && (listFilter === 'all' || (listFilter === MAIN_LIST ? !row.productionList : row.productionList === listFilter))
      && (!q || row.sourcePath.toLowerCase().includes(q) || row.targetUrl.toLowerCase().includes(q)));
  }, [redirects, query, stateFilter, listFilter]);

  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = visible.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  // A new search or filter starts again from page 1.
  useEffect(() => {
    setPage(1);
  }, [query, stateFilter, listFilter, pageSize]);

  const counts = useMemo(() => {
    const result: Record<RedirectState, number> = { production: 0, staging: 0, off: 0 };
    for (const row of redirects) result[redirectState(row)] += 1;
    return result;
  }, [redirects]);

  const selectedIds = [...selected].filter(id => visible.some(row => row.id === id));
  const allPageSelected = pageRows.length > 0 && pageRows.every(row => selected.has(row.id));
  const allVisibleSelected = visible.length > 0 && visible.every(row => selected.has(row.id));
  const uploadErrors = upload?.rows.filter(row => row.error) ?? [];
  const uploadValid = upload?.rows.filter(row => row.input) ?? [];

  function togglePage() {
    const next = new Set(selected);
    for (const row of pageRows) {
      if (allPageSelected) next.delete(row.id);
      else next.add(row.id);
    }
    setSelected(next);
  }

  function toggle(id: number) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  }

  if (loading) return <p className="p-6 text-sm text-slate-500">Loading redirects…</p>;

  return (
    <div className="p-6">
      <h2 className="mb-1 text-sm font-bold text-slate-700">Redirects</h2>
      <p className="mb-4 max-w-3xl text-xs text-slate-500">
        Send visitors from an old URL to a new one. Redirects run on Cloudflare (Bulk Redirects), before the site.
        Green is live on production, amber is live on staging only, red is disabled or not published.
        A redirect URL that starts with / stays on the same site, so staging goes to staging.
      </p>

      {notConfigured.length > 0 && (
        <p className="mb-4 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {notConfigured.map(item => item.label).join(' and ')} Cloudflare is not set up on the Vault.
          Add CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (token permissions: Account Filter Lists Edit,
          Account Rulesets Edit), then redeploy. You can still add redirects; they publish once it is set up.
        </p>
      )}

      {/* Add / edit */}
      <div className="mb-6 max-w-4xl rounded-lg border border-slate-200 bg-white p-4">
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">
          {editingId ? 'Edit redirect' : 'Add a redirect'}
        </h3>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Old URL (origin)</span>
            <input
              value={form.sourcePath}
              onChange={event => setForm({ ...form, sourcePath: event.target.value })}
              placeholder="/old-page or https://vls-online.com/old-page"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Redirect URL (destination)</span>
            <input
              value={form.targetUrl}
              onChange={event => setForm({ ...form, targetUrl: event.target.value })}
              placeholder="/new-page or https://…"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-4">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Redirect type</span>
            <select
              value={form.statusCode}
              onChange={event => setForm({ ...form, statusCode: Number(event.target.value) as RedirectStatusCode })}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              <option value={301}>301 — permanent</option>
              <option value={302}>302 — temporary</option>
            </select>
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={form.preserveQuery}
              onChange={event => setForm({ ...form, preserveQuery: event.target.checked })}
            />
            Pass query string (?utm_… etc.)
          </label>
          {!editingId && (
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600">After saving</span>
              <select
                value={form.publish}
                onChange={event => setForm({ ...form, publish: event.target.value as RedirectPublishTarget })}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="none">Don't publish yet</option>
                <option value="staging">Publish to staging</option>
                <option value="production">Publish to production (and staging)</option>
              </select>
            </label>
          )}
          <div className="flex gap-2 pb-0.5">
            <button
              type="button"
              disabled={busy}
              onClick={submitForm}
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {editingId ? 'Save changes' : 'Add redirect'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
        {formError && <p className="mt-2 text-sm text-red-600">{formError}</p>}
      </div>

      {/* Bulk tools */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => downloadCsv('redirects-template.csv', redirectTemplateCsv())}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
        >
          Download template
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => fileInput.current?.click()}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Bulk upload CSV
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={event => {
            const file = event.target.files?.[0];
            if (file) void readFile(file);
          }}
        />
        <button
          type="button"
          disabled={redirects.length === 0}
          onClick={downloadAll}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Download all
        </button>
        <button
          type="button"
          disabled={busy || notConfigured.length === environments.length}
          onClick={importFromCloudflare}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          title="Copy redirects already in the Cloudflare lists into this table"
        >
          Import from Cloudflare
        </button>
        {busy && <span className="text-xs text-slate-500">Working…</span>}
      </div>

      {upload && (
        <div className="mb-6 max-w-4xl rounded-lg border border-blue-200 bg-blue-50 p-4">
          <p className="text-sm font-medium text-slate-800">
            {upload.name}: {uploadValid.length} redirect(s) ready
            {uploadErrors.length > 0 && <span className="text-red-700">, {uploadErrors.length} row(s) with problems</span>}
          </p>
          {uploadErrors.length > 0 && (
            <ul className="mt-2 max-h-40 list-disc overflow-auto pl-5 text-xs text-red-700">
              {uploadErrors.map(row => <li key={row.line}>Line {row.line}: {row.error}</li>)}
            </ul>
          )}
          <p className="mt-2 text-xs text-slate-600">
            Rows whose old URL already exists replace that redirect. Fix the file and upload again to include rows with problems.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select
              value={uploadPublish}
              onChange={event => setUploadPublish(event.target.value as RedirectPublishTarget)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="none">Don't publish yet</option>
              <option value="staging">Publish to staging</option>
              <option value="production">Publish to production (and staging)</option>
            </select>
            <button
              type="button"
              disabled={busy || uploadValid.length === 0}
              onClick={submitUpload}
              className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              Upload {uploadValid.length} redirect(s)
            </button>
            <button
              type="button"
              onClick={() => setUpload(null)}
              className="rounded-md border border-slate-300 bg-white px-4 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
      {message && <p className="mb-3 text-sm text-emerald-700">{message}</p>}

      {/* Filters + selection actions */}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="Search old or redirect URL"
          className="w-64 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
        {STATE_FILTERS.map(item => (
          <button
            key={item.id}
            type="button"
            onClick={() => setStateFilter(item.id)}
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              stateFilter === item.id ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {item.label}
            {item.id === 'all' ? ` (${redirects.length})` : ` (${counts[item.id]})`}
          </button>
        ))}
        {extraLists.length > 0 && (
          <select
            value={listFilter}
            onChange={event => setListFilter(event.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
            title="Which production Cloudflare list the redirect lives in"
          >
            <option value="all">All lists</option>
            <option value={MAIN_LIST}>Main list ({redirects.filter(row => !row.productionList).length})</option>
            {extraLists.map(name => (
              <option key={name} value={name}>
                {redirectListLabel(name)} ({redirects.filter(row => row.productionList === name).length})
              </option>
            ))}
          </select>
        )}
        {selectedIds.length > 0 && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500">{selectedIds.length} selected</span>
            <button type="button" disabled={busy} onClick={() => publishIds(selectedIds, 'staging')}
              className="rounded-md bg-amber-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-600 disabled:opacity-50">
              Publish to staging
            </button>
            <button type="button" disabled={busy} onClick={() => publishIds(selectedIds, 'production')}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
              Publish to production
            </button>
            <button type="button" disabled={busy} onClick={() => changeStatus(selectedIds, 'disable')}
              className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50">
              Disable
            </button>
          </div>
        )}
      </div>

      {allPageSelected && !allVisibleSelected && pageCount > 1 && (
        <p className="mb-2 text-xs text-slate-600">
          All {pageRows.length} on this page are selected.{' '}
          <button type="button" className="font-medium text-blue-600 hover:underline"
            onClick={() => setSelected(new Set(visible.map(row => row.id)))}>
            Select all {visible.length} that match
          </button>
        </p>
      )}
      {allVisibleSelected && pageCount > 1 && (
        <p className="mb-2 text-xs text-slate-600">
          All {visible.length} that match are selected.{' '}
          <button type="button" className="font-medium text-blue-600 hover:underline" onClick={() => setSelected(new Set())}>
            Clear selection
          </button>
        </p>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="w-8 px-3 py-2">
                <input type="checkbox" checked={allPageSelected} onChange={togglePage} aria-label="Select all on this page" />
              </th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Old URL</th>
              <th className="px-3 py-2">Redirect URL</th>
              <th className="px-3 py-2">Type</th>
              <th className="px-3 py-2">Query</th>
              <th className="px-3 py-2">Updated</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visible.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-sm text-slate-500">
                  {redirects.length === 0
                    ? 'No redirects yet. Add one above, upload a CSV, or import what is already in Cloudflare.'
                    : 'No redirects match.'}
                </td>
              </tr>
            )}
            {pageRows.map(row => {
              const state = redirectState(row);
              return (
                <tr key={row.id} className={editingId === row.id ? 'bg-blue-50' : undefined}>
                  <td className="px-3 py-2 align-top">
                    <input type="checkbox" checked={selected.has(row.id)} onChange={() => toggle(row.id)} />
                  </td>
                  <td className="relative px-3 py-2 align-top">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={event => {
                        event.stopPropagation();
                        setMenuId(menuId === row.id ? null : row.id);
                      }}
                      className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold disabled:opacity-60 ${STATE_STYLES[state]}`}
                      title={[
                        row.stagingLive ? `Staging since ${formatDate(row.stagingPublishedAt)}` : 'Not on staging',
                        row.productionLive ? `Production since ${formatDate(row.productionPublishedAt)}` : 'Not on production',
                      ].join('\n')}
                    >
                      {redirectStateLabel(row)} ▾
                    </button>
                    {menuId === row.id && (
                      <div
                        className="absolute left-3 top-9 z-10 w-56 rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg"
                        onClick={event => event.stopPropagation()}
                      >
                        {!row.stagingLive && (
                          <button type="button" className="block w-full px-3 py-1.5 text-left hover:bg-slate-50"
                            onClick={() => { setMenuId(null); publishIds([row.id], 'staging'); }}>
                            <span className="mr-2 inline-block h-2 w-2 rounded-full bg-amber-500" />Publish to staging
                          </button>
                        )}
                        {!row.productionLive && (
                          <button type="button" className="block w-full px-3 py-1.5 text-left hover:bg-slate-50"
                            onClick={() => { setMenuId(null); publishIds([row.id], 'production'); }}>
                            <span className="mr-2 inline-block h-2 w-2 rounded-full bg-emerald-600" />Publish to production
                          </button>
                        )}
                        {row.productionLive && (
                          <button type="button" className="block w-full px-3 py-1.5 text-left hover:bg-slate-50"
                            onClick={() => { setMenuId(null); changeStatus([row.id], 'unpublish-production'); }}>
                            <span className="mr-2 inline-block h-2 w-2 rounded-full bg-amber-500" />Remove from production
                          </button>
                        )}
                        {(row.stagingLive || row.productionLive || row.enabled) && (
                          <button type="button" className="block w-full px-3 py-1.5 text-left text-red-700 hover:bg-red-50"
                            onClick={() => { setMenuId(null); changeStatus([row.id], 'disable'); }}>
                            <span className="mr-2 inline-block h-2 w-2 rounded-full bg-red-600" />Disable
                          </button>
                        )}
                      </div>
                    )}
                    {row.lastError && (
                      <p className="mt-1 max-w-[14rem] text-[11px] leading-tight text-red-600" title={row.lastError}>
                        Last publish failed
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2 align-top font-mono text-xs text-slate-800 break-all">
                    {row.sourcePath}
                    {row.productionList && (
                      <span className="ml-2 whitespace-nowrap rounded bg-violet-100 px-1.5 py-0.5 font-sans text-[10px] font-medium text-violet-700"
                        title={`Lives in the Cloudflare list ${row.productionList}. Publishing updates that list.`}>
                        {redirectListLabel(row.productionList)}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 align-top font-mono text-xs text-slate-600 break-all">
                    {row.targetUrl}
                    {(row.subpathMatching || row.preservePathSuffix) && (
                      <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 font-sans text-[10px] text-slate-500"
                        title="Set in Cloudflare: also matches pages below this path">
                        subpaths
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 align-top text-xs text-slate-600">{row.statusCode}</td>
                  <td className="px-3 py-2 align-top text-xs text-slate-600">{row.preserveQuery ? 'Passed' : 'Dropped'}</td>
                  <td className="px-3 py-2 align-top text-xs text-slate-500" title={row.updatedBy ?? ''}>
                    {formatDate(row.updatedAt)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right align-top">
                    <button type="button" disabled={busy} onClick={() => startEdit(row)}
                      className="mr-2 text-xs font-medium text-blue-600 hover:underline disabled:opacity-50">
                      Edit
                    </button>
                    <button type="button" disabled={busy} onClick={() => remove(row)}
                      className="text-xs font-medium text-red-600 hover:underline disabled:opacity-50">
                      Delete
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {visible.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span>
            Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, visible.length)} of {visible.length}
          </span>
          <label className="flex items-center gap-1">
            Per page
            <select
              value={pageSize}
              onChange={event => setPageSize(Number(event.target.value))}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
            >
              {PAGE_SIZES.map(size => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
          {pageCount > 1 && (
            <div className="ml-auto flex items-center gap-1">
              <button type="button" disabled={currentPage === 1} onClick={() => setPage(1)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 hover:bg-slate-50 disabled:opacity-40">
                « First
              </button>
              <button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 hover:bg-slate-50 disabled:opacity-40">
                ‹ Prev
              </button>
              <span className="px-2">Page {currentPage} of {pageCount}</span>
              <button type="button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 hover:bg-slate-50 disabled:opacity-40">
                Next ›
              </button>
              <button type="button" disabled={currentPage === pageCount} onClick={() => setPage(pageCount)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 hover:bg-slate-50 disabled:opacity-40">
                Last »
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
