import { asFiledText, formatDate, formatINR, type FinancialView } from '../../lib';
import type { ChartRow } from './chartRows';
import { AlertIcon, GapIcon, PencilIcon, RevisedIcon } from '../ui/Icons';
import type { ReactNode } from 'react';

function Note({ tone, icon, children }: { tone: 'adjusted' | 'conflict' | 'missing' | 'revised'; icon: ReactNode; children: ReactNode }) {
  const styles = {
    adjusted: 'bg-adjusted-soft text-amber-900',
    conflict: 'bg-conflict-soft text-rose-900',
    missing: 'bg-missing-soft text-slate-700',
    revised: 'bg-slate-100 text-slate-700',
  }[tone];
  return (
    <p className={`mt-2 flex gap-2 rounded-md px-2.5 py-2 text-xs leading-snug ${styles}`}>
      <span className="mt-px shrink-0 [&>svg]:size-3.5">{icon}</span>
      <span>{children}</span>
    </p>
  );
}

/** Tooltip card for one financial year. Lists every status that applies to it. */
export function ChartTooltip({ row, view }: { row: ChartRow; view: FinancialView }) {
  const margin =
    row.revenue !== null && row.profit !== null && row.revenue > 0
      ? `${Math.round((row.profit / row.revenue) * 1000) / 10}%`
      : null;
  const d = row.filing?.details.kind === 'accounts' ? row.filing.details : null;
  const original = row.revisions[row.revisions.length - 1];

  return (
    <div className="w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-lg">
      <p className="flex items-baseline justify-between gap-2">
        <span className="font-semibold text-slate-900">{row.label}</span>
        {row.isPartial && <span className="text-xs text-slate-500">Part year</span>}
      </p>

      {row.status === 'missing' ? (
        <Note tone="missing" icon={<GapIcon />}>
          No accounts found for this year. It's a gap in the records, not a zero.
        </Note>
      ) : (
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 tabular-nums">
          <dt className="flex items-center gap-1.5 text-slate-500">
            <span aria-hidden="true" className="size-2 rounded-sm bg-revenue" />
            Revenue
          </dt>
          <dd className="text-right font-medium text-slate-900">{row.revenue !== null ? formatINR(row.revenue) : '—'}</dd>
          <dt className="flex items-center gap-1.5 text-slate-500">
            <span aria-hidden="true" className={`size-2 rounded-sm ${row.profit !== null && row.profit < 0 ? 'bg-loss' : 'bg-profit'}`} />
            {row.profit !== null && row.profit < 0 ? 'Loss' : 'Profit'}
          </dt>
          <dd className="text-right font-medium text-slate-900">{row.profit !== null ? formatINR(row.profit) : '—'}</dd>
          {margin && (
            <>
              <dt className="text-slate-500">Margin</dt>
              <dd className="text-right text-slate-700">{margin}</dd>
            </>
          )}
        </dl>
      )}

      {row.status === 'corrected' && d && view === 'corrected' && (
        <Note tone="adjusted" icon={<PencilIcon />}>
          <strong className="font-semibold">Unit corrected.</strong> Filed as {asFiledText(d.revenueAsFiled, d.unit)} revenue and{' '}
          {asFiledText(d.profitAsFiled, d.unit)} profit, almost certainly meant in crores.
        </Note>
      )}
      {row.status === 'corrected' && view === 'asFiled' && row.revenueInr !== null && (
        <Note tone="conflict" icon={<AlertIcon />}>
          <strong className="font-semibold">Shown as filed.</strong> Likely a unit error. Corrected revenue: {formatINR(row.revenueInr)}.
        </Note>
      )}
      {original && row.filing && (
        <Note tone="revised" icon={<RevisedIcon />}>
          <strong className="font-semibold">Revised {formatDate(row.filing.filed)}.</strong> Originally {formatINR(original.reported.revenueInr)}{' '}
          revenue and {formatINR(original.reported.profitInr)} profit.
        </Note>
      )}
      {row.isPartial && row.status !== 'missing' && (
        <p className="mt-2 text-xs text-slate-500">First year after incorporation, so less than 12 months.</p>
      )}
    </div>
  );
}
