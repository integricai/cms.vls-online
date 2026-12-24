import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

// Building blocks for help articles: screenshots, numbered steps, notes.

export function Shot({ src, alt, caption }: { src: string; alt: string; caption?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const url = `/help/${src}.webp`;
  return (
    <figure className="my-5">
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Click to enlarge"
        className="block w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:shadow-md"
      >
        <img src={url} alt={alt} loading="lazy" className="block w-full" />
      </button>
      {caption ? <figcaption className="mt-2 text-xs text-slate-500">{caption}</figcaption> : null}
      {open ? (
        <div
          role="dialog"
          aria-label={alt}
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-slate-900/80 p-6"
        >
          <img src={url} alt={alt} className="max-h-full max-w-full rounded-lg shadow-2xl" />
        </div>
      ) : null}
    </figure>
  );
}

/** A red numbered badge that matches the numbers drawn on the screenshots. */
export function N({ n }: { n: number }) {
  return (
    <span className="mx-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-600 align-[-3px] text-[11px] font-bold text-white">
      {n}
    </span>
  );
}

/** A button, tab or field name as it appears on screen. */
export function UI({ children }: { children: ReactNode }) {
  return <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[0.85em] font-semibold text-slate-800">{children}</span>;
}

export function Steps({ children }: { children: ReactNode }) {
  return <ol className="my-4 list-decimal space-y-2 pl-6 text-sm leading-relaxed text-slate-700 marker:font-semibold marker:text-slate-400">{children}</ol>;
}

export function Bullets({ children }: { children: ReactNode }) {
  return <ul className="my-3 list-disc space-y-1.5 pl-6 text-sm leading-relaxed text-slate-700 marker:text-slate-300">{children}</ul>;
}

export function P({ children }: { children: ReactNode }) {
  return <p className="my-3 text-sm leading-relaxed text-slate-700">{children}</p>;
}

export function H({ id, children }: { id?: string; children: ReactNode }) {
  return <h3 id={id} className="mb-2 mt-8 scroll-mt-4 text-base font-semibold text-slate-900">{children}</h3>;
}

type NoteKind = 'tip' | 'warn' | 'info';

const NOTE_STYLES: Record<NoteKind, { box: string; label: string }> = {
  tip: { box: 'border-emerald-200 bg-emerald-50 text-emerald-900', label: 'Tip' },
  warn: { box: 'border-amber-200 bg-amber-50 text-amber-900', label: 'Watch out' },
  info: { box: 'border-sky-200 bg-sky-50 text-sky-900', label: 'Good to know' },
};

export function Note({ kind = 'info', children }: { kind?: NoteKind; children: ReactNode }) {
  const style = NOTE_STYLES[kind];
  return (
    <div className={`my-4 rounded-lg border px-4 py-3 text-sm leading-relaxed ${style.box}`}>
      <span className="font-semibold">{style.label}: </span>
      {children}
    </div>
  );
}

/** Two-column table of field → what it means. */
export function Fields({ rows }: { rows: Array<[ReactNode, ReactNode]> }) {
  return (
    <div className="my-4 overflow-hidden rounded-lg border border-slate-200">
      <table className="w-full text-left text-sm">
        <tbody className="divide-y divide-slate-100">
          {rows.map(([name, text], index) => (
            <tr key={index} className="align-top">
              <th scope="row" className="w-48 bg-slate-50 px-3 py-2 font-semibold text-slate-800">{name}</th>
              <td className="px-3 py-2 text-slate-700">{text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Link to another help article. */
export function See({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Link to={`/help?article=${id}`} className="font-medium text-brand underline decoration-brand/30 underline-offset-2 hover:decoration-brand">
      {children}
    </Link>
  );
}
