import type { CompanyStory, InputError } from '../../lib';
import type { DataSource } from '../../hooks/useCompanyStory';
import { AlertIcon, CloseIcon, InfoIcon } from '../ui/Icons';

interface BannersProps {
  story: CompanyStory;
  source: DataSource;
  lastError: InputError | null;
  loaderOpen: boolean;
  onOpenLoader: () => void;
  onDismissError: () => void;
  onShowIssues: () => void;
}

/**
 * Page-level notices:
 * - a failed custom load (shown after the drawer closes, so it isn't missed)
 * - custom data that loaded but had unreadable records
 */
export function Banners({ story, source, lastError, loaderOpen, onOpenLoader, onDismissError, onShowIssues }: BannersProps) {
  const rejected = story.dataQualityReport.rejected.length;
  if (loaderOpen) return null;

  return (
    <>
      {lastError && (
        <div role="alert" className="flex gap-3 rounded-xl border border-rose-200 bg-conflict-soft p-4 text-sm text-rose-900">
          <AlertIcon className="mt-0.5 size-5 shrink-0 text-conflict" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Your data couldn't be loaded: {lastError.title.charAt(0).toLowerCase() + lastError.title.slice(1)}</p>
            <p className="mt-0.5">{lastError.message} We're still showing the previous data.</p>
            {lastError.hint && <p className="mt-0.5 text-rose-800">{lastError.hint}</p>}
            <button
              type="button"
              onClick={onOpenLoader}
              className="mt-2 inline-flex min-h-9 items-center rounded-lg bg-white px-3 font-medium text-rose-900 ring-1 ring-rose-300 hover:bg-rose-50"
            >
              Fix and try again
            </button>
          </div>
          <button type="button" onClick={onDismissError} aria-label="Dismiss" className="-m-1 self-start rounded-md p-1.5 text-rose-700 hover:bg-rose-100">
            <CloseIcon className="size-4" />
          </button>
        </div>
      )}

      {source.kind === 'custom' && rejected > 0 && (
        <div role="status" className="flex gap-3 rounded-xl border border-amber-200 bg-adjusted-soft p-4 text-sm text-amber-950">
          <InfoIcon className="mt-0.5 size-5 shrink-0 text-adjusted" />
          <p className="min-w-0">
            Loaded, but {rejected} {rejected === 1 ? 'record' : 'records'} couldn't be read and {rejected === 1 ? 'was' : 'were'} left out.{' '}
            <button type="button" onClick={onShowIssues} className="font-medium underline">
              See which and why
            </button>
          </p>
        </div>
      )}
    </>
  );
}
