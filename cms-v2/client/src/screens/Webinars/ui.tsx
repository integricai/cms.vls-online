import type { ReactNode } from 'react';
import type { WebinarDisplayStatus } from '../../../../shared/types';

export const QUALIFICATIONS = ['ACCA', 'CIMA', 'CMA (USA)', 'CIA'];

const STATUS_STYLE: Record<WebinarDisplayStatus, string> = {
  Published: 'bg-[#DCFCE7] text-[#166534]',
  Draft: 'bg-[#F1F5F9] text-[#475569]',
  Full: 'bg-[#FEF3C7] text-[#92400E]',
  Completed: 'bg-[#E0E7FF] text-[#3730A3]',
  Cancelled: 'bg-[#FEE2E2] text-[#991B1B]',
};

export function StatusPill({ status }: { status: WebinarDisplayStatus }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[status]}`}>
      {status}
    </span>
  );
}

export function StatCard({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white px-5 py-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">{label}</div>
      <div className="mt-1.5 text-2xl font-bold text-slate-900">{value}</div>
      {hint ? <div className="mt-1 text-xs text-[#64748B]">{hint}</div> : null}
    </div>
  );
}

export function SeatBar({ count, limit }: { count: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, Math.round((count / limit) * 100)) : 0;
  const full = limit > 0 && count >= limit;
  return (
    <div className="min-w-[110px]">
      <div className="text-sm font-medium text-slate-800">
        {count} <span className="text-slate-400">/ {limit}</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: full ? '#D97706' : '#204280' }} />
      </div>
    </div>
  );
}

export function Card({ title, children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-xl border border-[#E2E8F0] bg-white p-5">
      {title ? (
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export const inputClass =
  'w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#204280] focus:ring-2 focus:ring-[#204280]/15 disabled:bg-slate-50';

export const buttonPrimary =
  'inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#204280] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1a3668] disabled:opacity-50';

export const buttonSecondary =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';

export const buttonSmall =
  'inline-flex items-center rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';

export function Label({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <span className="mb-1 block text-sm font-medium text-slate-700">
      {children}
      {hint ? <span className="ml-1 font-normal text-slate-400">{hint}</span> : null}
    </span>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{message}</div>;
}
