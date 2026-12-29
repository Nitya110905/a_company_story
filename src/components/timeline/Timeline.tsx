import { useState } from 'react';
import {
  filingSummary,
  formatDate,
  fyLabel,
  mostSevere,
  type CompanyStory,
  type CoverageCell,
  type FinancialView,
  type Issue,
  type TimelineEvent,
  type YearStory,
} from '../../lib';
import { SEVERITY_UI, SeverityBadge } from '../ui/severity';
import { AlertIcon, GapIcon, InfoIcon, RevisedIcon } from '../ui/Icons';

interface TimelineProps {
  story: CompanyStory;
  view: FinancialView;
  onShowFiling: (recordId: string) => void;
  onShowIssue: (issueId: string) => void;
}

const COVERAGE_TEXT: Record<CoverageCell['status'], { label: string; symbol: string; className: string }> = {
  found: { label: 'found', symbol: '✓', className: 'text-emerald-700' },
  missing: { label: 'not found', symbol: '○', className: 'text-slate-500' },
  awaited: { label: 'due, not yet seen', symbol: '…', className: 'text-slate-500' },
  not_yet_due: { label: 'not due yet', symbol: '–', className: 'text-slate-400' },
};

function CoverageChip({ name, cell }: { name: string; cell: CoverageCell | null }) {
  if (!cell) return null;
  const c = COVERAGE_TEXT[cell.status];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600 ring-1 ring-slate-200 ring-inset">
      <span aria-hidden="true" className={`font-semibold ${c.className}`}>
        {c.symbol}
      </span>
      {name} {c.label}
    </span>
  );
}

/** Worst issue for a year, ignoring plain notes. Missing accounts count as "missing". */
function yearSeverity(year: YearStory, issuesById: Map<string, Issue>) {
  const severities = year.issueIds.map((id) => issuesById.get(id)?.severity).filter((s) => s && s !== 'info');
  return mostSevere(severities as NonNullable<(typeof severities)[number]>[]);
}

function EventItem({ event, issuesById, onShowIssue }: { event: TimelineEvent; issuesById: Map<string, Issue>; onShowIssue: (id: string) => void }) {
  const flagged = event.issueIds.map((id) => issuesById.get(id)).filter((i): i is Issue => !!i && i.severity !== 'info');
  return (
    <li className="min-w-0">
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="font-medium [overflow-wrap:anywhere] text-slate-900">{event.title}</span>
        <span className="text-xs text-slate-400">{formatDate(event.date)}</span>
      </p>
      {event.detail && <p className="mt-0.5 text-sm [overflow-wrap:anywhere] text-slate-600">{event.detail}</p>}
      {event.related.map((r) => (
        <p key={r.recordId} className="mt-1.5 flex gap-2 rounded-md bg-conflict-soft px-2.5 py-1.5 text-xs text-rose-900">
          <AlertIcon className="mt-px size-3.5 shrink-0 text-conflict" />
          <span>{r.text}</span>
        </p>
      ))}
      {flagged.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {flagged.map((i) => (
            <button key={i.id} type="button" onClick={() => onShowIssue(i.id)} className="inline-flex min-h-9 max-w-full items-center rounded-lg text-left">
              <SeverityBadge severity={i.severity} wrap>See issue: {i.title}</SeverityBadge>
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

function YearCard({
  year,
  story,
  view,
  issuesById,
  onShowFiling,
  onShowIssue,
  last,
}: {
  year: YearStory;
  story: CompanyStory;
  view: FinancialView;
  issuesById: Map<string, Issue>;
  onShowFiling: (id: string) => void;
  onShowIssue: (id: string) => void;
  last: boolean;
}) {
  const [open, setOpen] = useState(false);
  const severity = yearSeverity(year, issuesById);
  const filings = story.filings.filter((f) => f.fy === year.fy);
  const headline = view === 'asFiled' && year.headlineAsFiled ? year.headlineAsFiled : year.headline;
  const dot = year.financials.status === 'missing' ? SEVERITY_UI.missing.dot : severity ? SEVERITY_UI[severity].dot : 'bg-revenue ring-blue-100';
  const panelId = `year-panel-${year.fy}`;

  return (
    <li className="relative grid grid-cols-[1.25rem_1fr] gap-x-3 sm:grid-cols-[1.5rem_1fr] sm:gap-x-5">
      {/* Rail */}
      <div className="relative flex justify-center" aria-hidden="true">
        {!last && <span className="absolute top-5 bottom-0 w-px bg-slate-200" />}
        <span className={`relative mt-1.5 size-3 rounded-full ring-4 ${dot}`} />
      </div>

      <div className={`min-w-0 ${last ? 'pb-0' : 'pb-8'}`}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={panelId}
          className="group -mx-2 -my-1 flex w-[calc(100%+1rem)] items-start justify-between gap-3 rounded-lg px-2 py-1 text-left hover:bg-slate-50"
        >
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-base font-semibold text-slate-900">{year.label}</span>
              {year.isPartial && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">Part year</span>}
              {severity && <SeverityBadge severity={severity} />}
            </span>
            <span className={`mt-1 block text-sm leading-relaxed ${year.financials.status === 'missing' ? 'text-slate-500 italic' : 'text-slate-700'}`}>
              {headline}
            </span>
          </span>
          <span className="mt-1 shrink-0 text-xs font-medium whitespace-nowrap text-blue-700 group-hover:underline">
            {open ? 'Hide' : `${filings.length} ${filings.length === 1 ? 'filing' : 'filings'}`}
            <span aria-hidden="true" className={`ml-1 inline-block transition-transform ${open ? 'rotate-180' : ''}`}>
              ▾
            </span>
          </span>
        </button>

        {year.events.length > 0 && <ul className="mt-3 space-y-3 border-l-2 border-slate-100 pl-3">{year.events.map((e) => <EventItem key={e.key} event={e} issuesById={issuesById} onShowIssue={onShowIssue} />)}</ul>}

        <div className="mt-3 flex flex-wrap gap-1.5">
          <CoverageChip name="Accounts" cell={year.accounts} />
          <CoverageChip name="Annual return" cell={year.annualReturn} />
          {year.financials.status !== 'missing' && year.financials.revisions.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600 ring-1 ring-slate-200 ring-inset">
              <RevisedIcon aria-hidden="true" className="size-3.5 text-revised" />
              Revised accounts used
            </span>
          )}
          {year.shareholders !== null && (
            <span className="inline-flex items-center rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600 ring-1 ring-slate-200 ring-inset">
              {year.shareholders} shareholders
            </span>
          )}
        </div>

        {open && (
          <div id={panelId} className="mt-3 rounded-lg border border-slate-200 bg-slate-50/60">
            {filings.length === 0 ? (
              <p className="px-3 py-3 text-sm text-slate-500">No filings in our records for this year.</p>
            ) : (
              <ul className="divide-y divide-slate-200">
                {filings.map((f) => (
                  <li key={f.key} className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <div className="min-w-0">
                      <p className="text-sm">
                        <span className="font-medium text-slate-900">{f.form}</span>{' '}
                        <span className="font-mono text-xs text-slate-500">{f.id}</span>
                        {f.status === 'duplicate' && <span className="ml-2 text-xs text-slate-500">(duplicate, merged)</span>}
                        {f.status === 'superseded' && <span className="ml-2 text-xs text-slate-500">(replaced by {f.supersededBy})</span>}
                      </p>
                      <p className="text-xs [overflow-wrap:anywhere] text-slate-600">
                        {filingSummary(f)} · filed {formatDate(f.filed)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onShowFiling(f.key)}
                      className="-my-1.5 inline-flex min-h-9 items-center self-start text-xs font-medium whitespace-nowrap text-blue-700 hover:underline"
                    >
                      View in filings
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/** The year-by-year story, oldest first, ending with any filings still awaited. */
export function Timeline({ story, view, onShowFiling, onShowIssue }: TimelineProps) {
  const issuesById = new Map(story.dataQualityReport.issues.map((i) => [i.id, i]));
  const lastFy = story.yearlyStory[story.yearlyStory.length - 1]?.fy;
  const awaitedRows = story.dataQualityReport.coverage.filter(
    (r) => (!lastFy || r.fy > lastFy) && (r.accounts.status === 'awaited' || r.annualReturn.status === 'awaited'),
  );
  const awaitedIssues = story.dataQualityReport.issues.filter((i) => i.code === 'FILINGS_AWAITED');

  return (
    <section aria-labelledby="timeline-heading" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8">
      <h2 id="timeline-heading" className="text-lg font-semibold tracking-tight text-slate-900">
        Year by year
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        What the filings say happened each financial year, oldest first. Tap a year to see the filings behind it.
      </p>

      {story.yearlyStory.length === 0 ? (
        <div className="mt-6 grid place-items-center rounded-xl border border-dashed border-slate-300 px-6 py-12 text-center">
          <GapIcon className="size-6 text-slate-400" />
          <p className="mt-2 font-medium text-slate-700">No history to tell yet</p>
          <p className="mt-1 max-w-sm text-sm text-slate-500">Once filings appear in the data, each year's milestones will show here.</p>
        </div>
      ) : (
        <ol className="mt-6">
          {story.yearlyStory.map((y, i) => (
            <YearCard
              key={y.fy}
              year={y}
              story={story}
              view={view}
              issuesById={issuesById}
              onShowFiling={onShowFiling}
              onShowIssue={onShowIssue}
              last={i === story.yearlyStory.length - 1 && awaitedRows.length === 0}
            />
          ))}
          {awaitedRows.map((r, i) => {
            const issue = awaitedIssues.find((a) => a.fy === r.fy);
            return (
              <li key={r.fy} className="relative grid grid-cols-[1.25rem_1fr] gap-x-3 sm:grid-cols-[1.5rem_1fr] sm:gap-x-5">
                <div className="relative flex justify-center" aria-hidden="true">
                  {i < awaitedRows.length - 1 && <span className="absolute top-5 bottom-0 w-px bg-slate-200" />}
                  <span className={`relative mt-1.5 size-3 rounded-full ring-4 ${SEVERITY_UI.missing.dot}`} />
                </div>
                <div className="min-w-0 rounded-lg border border-dashed border-slate-300 px-3 py-3">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold text-slate-900">{fyLabel(r.fy)}</span>
                    <SeverityBadge severity="missing">Due, not yet seen</SeverityBadge>
                  </p>
                  <p className="mt-1 flex gap-2 text-sm text-slate-600">
                    <InfoIcon className="mt-0.5 size-4 shrink-0 text-slate-400" />
                    <span>{issue?.explanation ?? 'Filings for this year were due but are not in our data yet.'}</span>
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
