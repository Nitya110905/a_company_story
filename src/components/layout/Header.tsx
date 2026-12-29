import { useState } from 'react';
import { formatDate, type CompanyStory } from '../../lib';
import type { DataSource } from '../../hooks/useCompanyStory';
import { UploadIcon } from '../ui/Icons';

interface HeaderProps {
  story: CompanyStory;
  source: DataSource;
  onOpenLoader: () => void;
}

const SECTIONS: [string, string][] = [
  ['#summary', 'Summary'],
  ['#financials', 'Revenue & profit'],
  ['#story', 'Year by year'],
  ['#data-quality', 'Data quality'],
  ['#filings', 'All filings'],
];

/** Names longer than this are clamped to two lines with a "Show full name" toggle. */
const LONG_NAME = 70;

export function Header({ story, source, onOpenLoader }: HeaderProps) {
  const [expanded, setExpanded] = useState(false);
  const isLong = Array.from(story.company).length > LONG_NAME;

  const meta = [
    story.incorporatedOn && `Incorporated ${formatDate(story.incorporatedOn)}`,
    story.latestFiledOn && `Latest filing ${formatDate(story.latestFiledOn)}`,
    story.asOf && `As of ${formatDate(story.asOf)}`,
  ].filter(Boolean);

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-[1120px] items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <a href="/" className="flex min-h-10 items-center gap-2 text-sm font-semibold tracking-tight text-slate-900">
          <span aria-hidden="true" className="grid size-7 place-items-center rounded-md bg-slate-900 text-xs font-bold text-white">
            F
          </span>
          FileSure
          <span className="hidden font-normal text-slate-400 sm:inline">/ A company's story</span>
        </a>
        <button
          type="button"
          onClick={onOpenLoader}
          aria-haspopup="dialog"
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
        >
          <UploadIcon className="size-4" />
          <span className="hidden sm:inline">Try your own data</span>
          <span className="sm:hidden">Your data</span>
        </button>
      </div>

      <div className="mx-auto max-w-[1120px] px-4 pt-6 pb-8 sm:px-6 sm:pt-10 lg:px-8">
        <SourceBadge source={source} note={story.note} />
        <h1
          title={isLong ? story.company : undefined}
          className={`mt-3 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] text-slate-900 sm:text-4xl ${
            isLong && !expanded ? 'line-clamp-2' : ''
          }`}
        >
          {story.company}
        </h1>
        {isLong && (
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="mt-1 text-sm font-medium text-blue-700 hover:underline"
          >
            {expanded ? 'Show less' : 'Show full name'}
          </button>
        )}
        {meta.length > 0 && (
          <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-sm text-slate-500">
            {meta.map((m, i) => (
              <span key={m as string} className="flex items-center gap-3">
                {i > 0 && <span aria-hidden="true" className="hidden text-slate-300 sm:inline">·</span>}
                {m}
              </span>
            ))}
          </p>
        )}
        <nav aria-label="Sections" className="mt-6 -mb-2">
          <ul className="flex flex-wrap gap-x-1 gap-y-1 text-sm">
            {SECTIONS.map(([href, label]) => (
              <li key={href}>
                <a
                  href={href}
                  className="inline-flex min-h-9 items-center rounded-md px-2.5 font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}

function SourceBadge({ source, note }: { source: DataSource; note: string | null }) {
  if (source.kind === 'sample') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-slate-400" />
        Sample data{note ? ': fictional company and figures' : ''}
      </span>
    );
  }
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800">
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-blue-500" />
      <span className="truncate">Your data: {source.name}</span>
    </span>
  );
}
