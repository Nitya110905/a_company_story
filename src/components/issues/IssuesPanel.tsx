import { useEffect, useState } from 'react';
import type { FocusRequest } from '../raw/RawFilings';
import { fyLabel, type CompanyStory, type CoverageCell, type FinancialView, type Issue, type Severity, SEVERITY_ORDER } from '../../lib';
import { SEVERITY_UI, SeverityBadge, issueDomId, revealElement } from '../ui/severity';
import { Switch } from '../ui/Switch';
import { InfoIcon } from '../ui/Icons';

interface IssuesPanelProps {
  story: CompanyStory;
  view: FinancialView;
  onViewChange: (view: FinancialView) => void;
  onShowFiling: (recordId: string) => void;
  focus: FocusRequest;
}

type Filter = 'all' | Severity;

function IssueCard({
  issue,
  view,
  onViewChange,
  onShowFiling,
}: {
  issue: Issue;
  view: FinancialView;
  onViewChange: (v: FinancialView) => void;
  onShowFiling: (id: string) => void;
}) {
  const ui = SEVERITY_UI[issue.severity];
  return (
    <li
      id={issueDomId(issue.id)}
      tabIndex={-1}
      className={`scroll-mt-6 rounded-xl border border-l-4 border-slate-200 bg-white p-4 transition-shadow sm:p-5 ${ui.card}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <SeverityBadge severity={issue.severity} />
        {issue.fy && <span className="text-xs font-medium text-slate-500">{fyLabel(issue.fy)}</span>}
      </div>
      <h3 className="mt-2 text-base font-semibold [overflow-wrap:anywhere] text-slate-900">{issue.title}</h3>
      <p className="mt-1 text-sm leading-relaxed [overflow-wrap:anywhere] text-slate-700">{issue.explanation}</p>

      <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2 sm:gap-4">
        <div className="rounded-lg bg-slate-50 px-3 py-2">
          <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Why it matters</dt>
          <dd className="mt-0.5 leading-relaxed text-slate-700">{issue.impact}</dd>
        </div>
        <div className="rounded-lg bg-slate-50 px-3 py-2">
          <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">What we did</dt>
          <dd className="mt-0.5 leading-relaxed text-slate-700">{issue.action}</dd>
        </div>
      </dl>

      {issue.code === 'UNIT_SUSPECTED' && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-adjusted-soft/60 px-3 py-2.5">
          <Switch
            checked={view === 'asFiled'}
            onChange={(on) => onViewChange(on ? 'asFiled' : 'corrected')}
            label="Show as filed"
            description="Also switches the chart and the year-by-year story."
          />
        </div>
      )}

      {issue.recordIds.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
          <span>{issue.recordIds.length === 1 ? 'Filing' : 'Filings'}:</span>
          {issue.recordIds.slice(0, 12).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => onShowFiling(id)}
              className="inline-flex min-h-8 max-w-[12rem] items-center truncate rounded-md border border-slate-300 px-2 font-mono text-xs text-slate-700 hover:bg-slate-50"
              title={`Show ${id} in the filings table`}
            >
              {id}
            </button>
          ))}
          {issue.recordIds.length > 12 && <span>and {issue.recordIds.length - 12} more</span>}
        </div>
      )}
    </li>
  );
}

const CELL: Record<CoverageCell['status'], { text: string; symbol: string; className: string }> = {
  found: { text: 'Found', symbol: '✓', className: 'text-emerald-700' },
  missing: { text: 'Not found', symbol: '○', className: 'text-slate-500' },
  awaited: { text: 'Not seen yet', symbol: '…', className: 'text-slate-500' },
  not_yet_due: { text: 'Not due', symbol: '–', className: 'text-slate-400' },
};

function CoverageGrid({ story }: { story: CompanyStory }) {
  const rows = story.dataQualityReport.coverage;
  if (!rows.length) return null;
  const cell = (c: CoverageCell) => (
    <td className="px-3 py-2">
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span aria-hidden="true" className={`w-3 text-center font-semibold ${CELL[c.status].className}`}>
          {CELL[c.status].symbol}
        </span>
        <span className={c.status === 'found' ? 'text-slate-700' : 'text-slate-500'}>{CELL[c.status].text}</span>
      </span>
    </td>
  );
  return (
    <div className="mt-8">
      <h3 className="text-base font-semibold text-slate-900">Filing checklist</h3>
      <p className="mt-1 text-sm text-slate-500">
        Every company files accounts and an annual return each year. "Not found" means not in our records. It doesn't prove the
        filing wasn't made.
      </p>
      <div className="mt-3 overflow-hidden rounded-lg border border-slate-200">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Accounts and annual returns found for each financial year</caption>
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Year</th>
              <th scope="col" className="px-3 py-2 font-medium">Accounts</th>
              <th scope="col" className="px-3 py-2 font-medium">Annual return</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.fy}>
                <th scope="row" className="px-3 py-2 font-medium whitespace-nowrap text-slate-900">
                  {r.fy}
                </th>
                {cell(r.accounts)}
                {cell(r.annualReturn)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Every problem found, why it matters, and what the page did about it. */
export function IssuesPanel({ story, view, onViewChange, onShowFiling, focus }: IssuesPanelProps) {
  const [filter, setFilter] = useState<Filter>('all');

  // "See issue" requests: clear the filter so the card is rendered, then scroll to it.
  useEffect(() => {
    if (focus?.kind !== 'issue') return;
    setFilter('all');
    const t = window.setTimeout(() => revealElement(issueDomId(focus.id)), 60);
    return () => window.clearTimeout(t);
  }, [focus]);

  useEffect(() => setFilter('all'), [story]);
  const { issues, counts, toReview } = story.dataQualityReport;
  const shown = filter === 'all' ? issues : issues.filter((i) => i.severity === filter);
  const available = SEVERITY_ORDER.filter((s) => counts[s] > 0);

  return (
    <section aria-labelledby="dq-heading" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8">
      <h2 id="dq-heading" className="text-lg font-semibold tracking-tight text-slate-900">
        Data quality: what we found and what we did
      </h2>
      <p className="mt-1 max-w-[70ch] text-sm leading-relaxed text-slate-500">
        We checked every filing before telling this story. Nothing has been hidden or silently changed: each card says what we found,
        why it matters, and how this page handles it.
      </p>

      {issues.length === 0 ? (
        <p className="mt-6 flex items-center gap-2 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <InfoIcon className="size-4 shrink-0" /> No problems found in this data.
        </p>
      ) : (
        <>
          <p className="mt-4 text-sm text-slate-700">
            {toReview > 0 ? (
              <>
                <strong className="font-semibold text-slate-900">{toReview}</strong> {toReview === 1 ? 'item needs' : 'items need'}{' '}
                your attention
              </>
            ) : (
              'Nothing needs your attention'
            )}
            {counts.info > 0 && <>, plus {counts.info} {counts.info === 1 ? 'note' : 'notes'} on how we tidied the data</>}.
          </p>

          <div role="group" aria-label="Filter issues" className="mt-4 flex flex-wrap gap-2">
            {(['all', ...available] as Filter[]).map((f) => {
              const active = filter === f;
              const label = f === 'all' ? 'All' : SEVERITY_UI[f].plural;
              const count = f === 'all' ? issues.length : counts[f];
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(f)}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium ${
                    active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {label}
                  <span className={`tabular-nums ${active ? 'text-slate-300' : 'text-slate-400'}`}>{count}</span>
                </button>
              );
            })}
          </div>

          <ul className="mt-5 space-y-3">
            {shown.map((i) => (
              <IssueCard key={i.id} issue={i} view={view} onViewChange={onViewChange} onShowFiling={onShowFiling} />
            ))}
          </ul>
        </>
      )}

      <CoverageGrid story={story} />
    </section>
  );
}
