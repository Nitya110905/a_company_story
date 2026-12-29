import type { ReactNode } from 'react';
import type { Severity } from '../../lib';
import { AlertIcon, GapIcon, InfoIcon, PencilIcon } from './Icons';

/** One visual language for every status on the page: colour + icon + words, never colour alone. */
export const SEVERITY_UI: Record<Severity, { label: string; plural: string; icon: ReactNode; badge: string; dot: string; card: string }> = {
  conflict: {
    label: 'Records disagree',
    plural: 'Records disagree',
    icon: <AlertIcon />,
    badge: 'bg-conflict-soft text-rose-800',
    dot: 'bg-conflict ring-conflict-soft',
    card: 'border-l-conflict',
  },
  error: {
    label: "Couldn't read",
    plural: "Couldn't read",
    icon: <AlertIcon />,
    badge: 'bg-conflict-soft text-rose-800',
    dot: 'bg-conflict ring-conflict-soft',
    card: 'border-l-conflict',
  },
  adjusted: {
    label: 'Corrected by us',
    plural: 'Corrected',
    icon: <PencilIcon />,
    badge: 'bg-adjusted-soft text-amber-900',
    dot: 'bg-adjusted ring-adjusted-soft',
    card: 'border-l-adjusted',
  },
  missing: {
    label: 'Missing',
    plural: 'Missing',
    icon: <GapIcon />,
    badge: 'bg-missing-soft text-slate-700',
    dot: 'bg-white ring-slate-300 border border-dashed border-slate-400',
    card: 'border-l-missing',
  },
  info: {
    label: 'Note',
    plural: 'Notes',
    icon: <InfoIcon />,
    badge: 'bg-slate-100 text-slate-700',
    dot: 'bg-slate-400 ring-slate-100',
    card: 'border-l-slate-300',
  },
};

/** wrap: let long text run onto more lines (flags, links) instead of truncating. */
export function SeverityBadge({ severity, children, wrap = false }: { severity: Severity; children?: ReactNode; wrap?: boolean }) {
  const ui = SEVERITY_UI[severity];
  return (
    <span
      className={`inline-flex max-w-full gap-1.5 px-2 py-0.5 text-xs font-medium [&>svg]:size-3.5 [&>svg]:shrink-0 ${
        wrap ? 'items-start rounded-lg text-left [&>svg]:mt-px' : 'items-center rounded-full'
      } ${ui.badge}`}
    >
      {ui.icon}
      <span className={`min-w-0 ${wrap ? '[overflow-wrap:anywhere]' : 'truncate'}`}>{children ?? ui.label}</span>
    </span>
  );
}

/** Scrolls to the first visible element among the ids and briefly highlights it. */
export function revealElement(...ids: string[]) {
  const el = ids.map((id) => document.getElementById(id)).find((e) => e && e.getClientRects().length > 0);
  if (!el) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  el.classList.add('reveal-highlight');
  window.setTimeout(() => el.classList.remove('reveal-highlight'), 2200);
  if (el instanceof HTMLElement) el.focus({ preventScroll: true });
}

/** DOM ids for issues and filings (issue ids contain ":" and "+", fine for getElementById). */
export const issueDomId = (issueId: string) => `issue-${issueId}`;
export const filingDomId = (key: string) => `filing-${key}`;
export const filingCardDomId = (key: string) => `filing-card-${key}`;
