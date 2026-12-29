import type { ReactNode } from 'react';

interface KpiTileProps {
  label: string;
  value: string;
  /** One supporting line under the value. */
  detail?: ReactNode;
  /** Amber edge for tiles that need attention. */
  tone?: 'default' | 'attention';
  className?: string;
}

export function KpiTile({ label, value, detail, tone = 'default', className = '' }: KpiTileProps) {
  return (
    <div
      className={`flex min-w-0 flex-col rounded-xl border bg-white p-4 sm:p-5 ${
        tone === 'attention' ? 'border-amber-300' : 'border-slate-200'
      } ${className}`}
    >
      <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</dt>
      <dd className="mt-2 text-xl font-semibold tracking-tight text-slate-900 tabular-nums [overflow-wrap:anywhere] sm:text-2xl">
        {value}
      </dd>
      {detail && <dd className="mt-1 text-xs leading-relaxed text-slate-500">{detail}</dd>}
    </div>
  );
}
