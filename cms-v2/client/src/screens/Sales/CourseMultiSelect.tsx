import { useEffect, useRef, useState } from 'react';

export type CourseOption = { key: string; label: string };

type Props = {
  options: CourseOption[];
  selected: string[];
  onChange: (next: string[]) => void;
};

/** Course picker for the report. No course picked means all courses. */
export default function CourseMultiSelect({ options, selected, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    function onDown(event: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const labelFor = new Map(options.map(option => [option.key, option.label]));
  const needle = search.trim().toLowerCase();
  const shown = needle ? options.filter(option => option.label.toLowerCase().includes(needle)) : options;
  const picked = new Set(selected);

  function toggle(key: string) {
    onChange(picked.has(key) ? selected.filter(item => item !== key) : [...selected, key]);
  }

  return (
    <div ref={boxRef} className="relative">
      <div
        role="button"
        tabIndex={0}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="input mt-1 flex min-h-[38px] cursor-pointer flex-wrap items-center gap-1"
        onClick={() => setOpen(value => !value)}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setOpen(value => !value);
          }
        }}
      >
        {selected.length === 0 ? (
          <span className="font-normal text-slate-400">All courses</span>
        ) : (
          selected.map(key => (
            <span key={key} className="inline-flex items-center gap-1 rounded bg-slate-600 px-1.5 py-0.5 text-[11px] font-semibold text-white">
              {labelFor.get(key) ?? key}
              <button
                type="button"
                aria-label={`Remove ${labelFor.get(key) ?? key}`}
                className="text-white/80 hover:text-white"
                onClick={event => {
                  event.stopPropagation();
                  toggle(key);
                }}
              >
                ×
              </button>
            </span>
          ))
        )}
      </div>
      {open ? (
        <div className="absolute left-0 right-0 z-20 mt-1 rounded-lg border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center gap-2 border-b border-slate-100 p-2">
            <input
              type="search"
              autoFocus
              className="input flex-1"
              placeholder="Search courses"
              value={search}
              onChange={event => setSearch(event.target.value)}
            />
            {selected.length > 0 ? (
              <button type="button" className="text-xs font-semibold text-blue-600 hover:underline" onClick={() => onChange([])}>
                All courses
              </button>
            ) : null}
          </div>
          <ul role="listbox" aria-multiselectable="true" className="max-h-72 overflow-auto py-1">
            {shown.length === 0 ? <li className="px-3 py-2 text-xs font-normal text-slate-500">No course matches.</li> : null}
            {shown.map(option => (
              <li key={option.key}>
                <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13px] font-normal text-slate-700 hover:bg-slate-50">
                  <input type="checkbox" checked={picked.has(option.key)} onChange={() => toggle(option.key)} />
                  {option.label}
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
