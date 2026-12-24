import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { canUsePayments, canUseWebinars, getCurrentUser, type AccessLevel } from '../../api/client';
import { HELP_ARTICLES, HELP_GROUPS, type HelpAccess, type HelpArticle } from './articles';

function canRead(access: HelpAccess, role: AccessLevel | undefined): boolean {
  if (role === 'admin') return true;
  switch (access) {
    case 'all':
      return true;
    case 'content':
      return canUsePayments(role);
    case 'webinars':
      return canUseWebinars(role);
    case 'migration':
      return canUsePayments(role) || role === 'viewer';
    case 'ops':
      return role === 'analyst';
    default:
      return false;
  }
}

function matches(article: HelpArticle, words: string[]): boolean {
  const haystack = `${article.title} ${article.summary} ${article.group} ${article.keywords}`.toLowerCase();
  return words.every(word => haystack.includes(word));
}

export default function Help() {
  const role = getCurrentUser()?.role;
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const topRef = useRef<HTMLDivElement>(null);

  const articles = useMemo(() => HELP_ARTICLES.filter(article => canRead(article.access, role)), [role]);
  const requested = params.get('article');
  const current = articles.find(article => article.id === requested) ?? articles[0];

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = words.length ? articles.filter(article => matches(article, words)) : [];

  useEffect(() => {
    topRef.current?.scrollIntoView({ block: 'start' });
  }, [current?.id]);

  function open(id: string) {
    setQuery('');
    setParams({ article: id });
  }

  if (!current) return null;

  return (
    <div className="flex min-h-full">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 overflow-y-auto border-r border-slate-200 bg-white px-3 py-5 lg:block">
        <h1 className="px-2 text-lg font-bold text-slate-900">Help</h1>
        <p className="mb-4 px-2 text-xs text-slate-500">How to use every part of the Vault.</p>
        {HELP_GROUPS.map(group => {
          const inGroup = articles.filter(article => article.group === group);
          if (inGroup.length === 0) return null;
          return (
            <div key={group} className="mb-4">
              <p className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{group}</p>
              {inGroup.map(article => (
                <button
                  key={article.id}
                  type="button"
                  onClick={() => open(article.id)}
                  className={`block w-full rounded-md px-2 py-1.5 text-left text-sm transition ${
                    article.id === current.id ? 'bg-brand/10 font-semibold text-brand' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {article.title}
                </button>
              ))}
            </div>
          );
        })}
      </aside>

      <div className="min-w-0 flex-1">
        <div ref={topRef} className="scroll-mt-0" />
        <div className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-6 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-4xl items-center gap-3">
            <div className="relative flex-1">
              <svg viewBox="0 0 20 20" fill="currentColor" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400">
                <path fillRule="evenodd" d="M9 3.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM2 9a7 7 0 1112.45 4.39l3.08 3.08a.75.75 0 11-1.06 1.06l-3.08-3.08A7 7 0 012 9z" clipRule="evenodd" />
              </svg>
              <input
                type="search"
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder="Search help, for example “redirect”, “price” or “sitemap”"
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
              />
            </div>
            <select
              aria-label="Choose an article"
              value={current.id}
              onChange={event => open(event.target.value)}
              className="rounded-lg border border-slate-300 py-2 pl-3 pr-8 text-sm lg:hidden"
            >
              {articles.map(article => <option key={article.id} value={article.id}>{article.title}</option>)}
            </select>
          </div>
          {words.length ? (
            <div className="mx-auto mt-2 max-w-4xl">
              {results.length === 0 ? (
                <p className="py-2 text-sm text-slate-500">Nothing matches “{query.trim()}”. Try a shorter word.</p>
              ) : (
                <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                  {results.map(article => (
                    <li key={article.id}>
                      <button type="button" onClick={() => open(article.id)} className="block w-full px-4 py-2.5 text-left hover:bg-slate-50">
                        <span className="text-sm font-semibold text-slate-900">{article.title}</span>
                        <span className="ml-2 text-xs text-slate-400">{article.group}</span>
                        <span className="block text-xs text-slate-500">{article.summary}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>

        <article className="mx-auto max-w-4xl px-6 pb-16 pt-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{current.group}</p>
          <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
            <h2 className="text-2xl font-bold text-slate-900">{current.title}</h2>
            {current.path ? (
              <Link to={current.path} className="rounded-lg bg-brand px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-brand/90">
                Open in the Vault →
              </Link>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-slate-500">{current.summary}</p>
          <div className="mt-4">{current.body()}</div>

          <ArticleNav articles={articles} current={current} onOpen={open} />
        </article>
      </div>
    </div>
  );
}

function ArticleNav({ articles, current, onOpen }: { articles: HelpArticle[]; current: HelpArticle; onOpen: (id: string) => void }) {
  const ordered = HELP_GROUPS.flatMap(group => articles.filter(article => article.group === group));
  const index = ordered.findIndex(article => article.id === current.id);
  const prev = ordered[index - 1];
  const next = ordered[index + 1];
  return (
    <div className="mt-12 grid gap-3 border-t border-slate-200 pt-6 sm:grid-cols-2">
      {prev ? (
        <button type="button" onClick={() => onOpen(prev.id)} className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-left hover:border-brand/40">
          <span className="text-xs text-slate-400">← Previous</span>
          <span className="block text-sm font-semibold text-slate-800">{prev.title}</span>
        </button>
      ) : <span />}
      {next ? (
        <button type="button" onClick={() => onOpen(next.id)} className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-right hover:border-brand/40">
          <span className="text-xs text-slate-400">Next →</span>
          <span className="block text-sm font-semibold text-slate-800">{next.title}</span>
        </button>
      ) : null}
    </div>
  );
}
