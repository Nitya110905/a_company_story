import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { filingSummary, formatDate, type CompanyStory, type Filing, type Issue } from '../../lib';
import { SeverityBadge, filingCardDomId, filingDomId, revealElement } from '../ui/severity';
import { GapIcon } from '../ui/Icons';

/**
 * issue      – an issue id
 * filing     – a filing id; the record we use is preferred over duplicate/replaced copies
 * filingKey  – one exact row (from the timeline's list, which shows every copy)
 */
export type FocusRequest = { kind: 'issue' | 'filing' | 'filingKey'; id: string; nonce: number } | null;

interface RawFilingsProps {
  story: CompanyStory;
  focus: FocusRequest;
  onShowIssue: (issueId: string) => void;
}

/** Issue codes already expressed elsewhere in the row, so they don't repeat as badges. */
const QUIET_CODES = new Set(['FY_DERIVED', 'DATE_FORMAT_NORMALIZED']);

const hidden = (f: Filing) => f.status === 'duplicate' || f.status === 'superseded';

function StatusBadge({ f }: { f: Filing }) {
  if (f.status === 'duplicate')
    return <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-700">Duplicate · merged into {f.id}</span>;
  if (f.status === 'superseded')
    return <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-700">Replaced by {f.supersededBy}</span>;
  if (f.status === 'conflicting')
    return <span className="rounded-full bg-conflict-soft px-2 py-0.5 text-xs font-medium text-rose-800">Conflicting copy</span>;
  return null;
}

function Flags({ f, issuesById, onShowIssue }: { f: Filing; issuesById: Map<string, Issue>; onShowIssue: (id: string) => void }) {
  const issues = f.issueIds.map((id) => issuesById.get(id)).filter((i): i is Issue => !!i && !QUIET_CODES.has(i.code));
  const status = <StatusBadge f={f} />;
  if (!issues.length && f.status === 'active') return <span className="text-xs text-slate-400">—</span>;
  return (
    <div className="flex min-w-0 flex-wrap gap-1.5">
      {status}
      {issues.map((i) => (
        <button key={i.id} type="button" onClick={() => onShowIssue(i.id)} className="inline-flex min-h-9 max-w-full items-center rounded-lg text-left" title={i.title}>
          <SeverityBadge severity={i.severity} wrap>{i.title}</SeverityBadge>
        </button>
      ))}
    </div>
  );
}

function FyCell({ f }: { f: Filing }) {
  if (!f.fy) return <span className="text-slate-400">—</span>;
  return f.fySource === 'derived' ? (
    <span className="italic" title="Worked out from the filing date (the filing gave no year)">
      {f.fy}
      <span aria-hidden="true">†</span>
      <span className="sr-only"> (worked out from filing date)</span>
    </span>
  ) : (
    <span>{f.fy}</span>
  );
}

function DateCell({ f }: { f: Filing }) {
  return (
    <>
      <span className="whitespace-nowrap">{formatDate(f.filed)}</span>
      {f.dateFormat !== 'iso' && <span className="block text-xs text-slate-400">written “{f.filedAsGiven.slice(0, 20)}”</span>}
    </>
  );
}

function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-xs font-medium text-slate-500">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 block h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-800"
      >
        {children}
      </select>
    </div>
  );
}

/** Every filing as received, with filters. Merged duplicates and replaced revisions sit behind a toggle. */
export function RawFilings({ story, focus, onShowIssue }: RawFilingsProps) {
  const ids = useId();
  const [form, setForm] = useState('all');
  const [fy, setFy] = useState('all');
  const [query, setQuery] = useState('');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);

  const issuesById = useMemo(() => new Map(story.dataQualityReport.issues.map((i) => [i.id, i])), [story]);
  const forms = useMemo(() => [...new Set(story.filings.map((f) => f.form))].sort(), [story]);
  const years = useMemo(() => [...new Set(story.filings.map((f) => f.fy).filter((y): y is string => !!y))].sort(), [story]);
  const removedCount = story.filings.filter(hidden).length;

  const isFlagged = (f: Filing) =>
    f.status !== 'active' || f.issueIds.some((id) => (issuesById.get(id)?.severity ?? 'info') !== 'info');

  const q = query.trim().toLowerCase();
  const rows = story.filings.filter(
    (f) =>
      (showRemoved || !hidden(f)) &&
      (form === 'all' || f.form === form) &&
      (fy === 'all' || f.fy === fy) &&
      (!flaggedOnly || isFlagged(f)) &&
      (!q || `${f.id} ${f.form} ${filingSummary(f)} ${f.note ?? ''}`.toLowerCase().includes(q)),
  );
  const filtered = form !== 'all' || fy !== 'all' || q !== '' || flaggedOnly;
  const clearFilters = () => {
    setForm('all');
    setFy('all');
    setQuery('');
    setFlaggedOnly(false);
  };

  // Jump-to-filing requests from the timeline and issue cards.
  useEffect(() => {
    if (focus?.kind !== 'filing' && focus?.kind !== 'filingKey') return;
    const target =
      focus.kind === 'filingKey'
        ? story.filings.find((f) => f.key === focus.id)
        : (story.filings.find((f) => f.id === focus.id && !hidden(f)) ?? story.filings.find((f) => f.id === focus.id));
    if (!target) return;
    clearFilters();
    if (hidden(target)) setShowRemoved(true);
    const t = window.setTimeout(() => revealElement(filingDomId(target.key), filingCardDomId(target.key)), 60);
    return () => window.clearTimeout(t);
  }, [focus, story]);

  // New data: reset everything.
  useEffect(() => {
    clearFilters();
    setShowRemoved(false);
  }, [story]);

  const desc = (f: Filing) => (
    <>
      <span className="line-clamp-3 [overflow-wrap:anywhere]" title={filingSummary(f)}>
        {filingSummary(f)}
      </span>
      {f.note && <span className="mt-0.5 line-clamp-2 block text-xs [overflow-wrap:anywhere] text-slate-500" title={f.note}>Note: {f.note}</span>}
    </>
  );

  return (
    <section aria-labelledby="raw-heading" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8">
      <h2 id="raw-heading" className="text-lg font-semibold tracking-tight text-slate-900">
        All filings
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        Every record exactly as we received it. Figures here are as filed, before any correction.{' '}
        <span className="whitespace-nowrap">† = year worked out from the filing date.</span>
      </p>

      {story.filings.length === 0 ? (
        <div className="mt-6 grid place-items-center rounded-xl border border-dashed border-slate-300 px-6 py-12 text-center">
          <GapIcon className="size-6 text-slate-400" />
          <p className="mt-2 font-medium text-slate-700">No filings in this data</p>
        </div>
      ) : (
        <>
          {/* Filters */}
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr]">
            <div className="min-w-0 sm:col-span-2 lg:col-span-1">
              <label htmlFor={`${ids}-q`} className="block text-xs font-medium text-slate-500">
                Search
              </label>
              <input
                id={`${ids}-q`}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ID, form or detail, e.g. S1239 or loan"
                className="mt-1 block h-10 w-full min-w-0 rounded-lg border border-slate-300 px-3 text-sm text-slate-800 placeholder:text-slate-400"
              />
            </div>
            <Select label="Form" value={form} onChange={setForm}>
              <option value="all">All forms</option>
              {forms.map((f) => (
                <option key={f} value={f}>
                  {f.length > 40 ? `${f.slice(0, 39)}…` : f}
                </option>
              ))}
            </Select>
            <Select label="Financial year" value={fy} onChange={setFy}>
              <option value="all">All years</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  FY {y}
                </option>
              ))}
            </Select>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-700">
            <label className="inline-flex min-h-9 cursor-pointer items-center gap-2">
              <input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} className="size-4 accent-slate-900" />
              Only flagged filings
            </label>
            {removedCount > 0 && (
              <label className="inline-flex min-h-9 cursor-pointer items-center gap-2">
                <input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} className="size-4 accent-slate-900" />
                Show merged and replaced records ({removedCount})
              </label>
            )}
          </div>

          <p className="mt-3 text-xs text-slate-500" aria-live="polite">
            Showing {rows.length} of {story.filings.length} records
            {filtered && (
              <>
                {' · '}
                <button type="button" onClick={clearFilters} className="font-medium text-blue-700 hover:underline">
                  Clear filters
                </button>
              </>
            )}
          </p>

          {rows.length === 0 ? (
            <p className="mt-3 rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">
              No filings match these filters.
            </p>
          ) : (
            <>
              {/* Desktop table */}
              <div className="mt-3 hidden overflow-hidden rounded-lg border border-slate-200 lg:block">
                <table className="w-full table-fixed text-left text-sm">
                  <caption className="sr-only">All filings</caption>
                  <colgroup>
                    <col className="w-[8.5rem]" />
                    <col className="w-[5.5rem]" />
                    <col className="w-[9.5rem]" />
                    <col className="w-[6rem]" />
                    <col />
                    <col className="w-[16rem]" />
                  </colgroup>
                  <thead className="bg-slate-50 text-xs text-slate-500">
                    <tr>
                      <th scope="col" className="px-3 py-2.5 font-medium">Filed</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">ID</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Form</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Year</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Details (as filed)</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Flags</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((f) => (
                      <tr
                        key={f.key}
                        id={filingDomId(f.key)}
                        tabIndex={-1}
                        className={`align-top ${hidden(f) ? 'bg-slate-50 text-slate-500' : 'text-slate-800'}`}
                      >
                        <td className="px-3 py-3">
                          <DateCell f={f} />
                        </td>
                        <td className={`px-3 py-3 font-mono text-xs ${hidden(f) ? 'line-through decoration-slate-400' : ''}`}>
                          <span className="block truncate" title={f.id}>{f.id}</span>
                        </td>
                        <td className="px-3 py-3">
                          <span className="line-clamp-2 [overflow-wrap:anywhere]" title={f.form}>{f.form}</span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <FyCell f={f} />
                        </td>
                        <td className="px-3 py-3">{desc(f)}</td>
                        <td className="px-3 py-3">
                          <Flags f={f} issuesById={issuesById} onShowIssue={onShowIssue} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile / tablet cards */}
              <ul className="mt-3 space-y-2.5 lg:hidden">
                {rows.map((f) => (
                  <li
                    key={f.key}
                    id={filingCardDomId(f.key)}
                    tabIndex={-1}
                    className={`rounded-lg border px-3.5 py-3 ${hidden(f) ? 'border-dashed border-slate-300 bg-slate-50' : 'border-slate-200 bg-white'}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 font-medium [overflow-wrap:anywhere] text-slate-900">{f.form}</p>
                      <span className={`shrink-0 font-mono text-xs text-slate-500 ${hidden(f) ? 'line-through' : ''}`}>
                        {f.id.length > 14 ? `${f.id.slice(0, 13)}…` : f.id}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Filed <DateCell f={f} /> · <FyCell f={f} />
                    </p>
                    <p className="mt-1.5 text-sm text-slate-700">{desc(f)}</p>
                    {(isFlagged(f) || f.issueIds.length > 0) && (
                      <div className="mt-2">
                        <Flags f={f} issuesById={issuesById} onShowIssue={onShowIssue} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
