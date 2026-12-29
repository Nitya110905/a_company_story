import { useCallback, useMemo, useState } from 'react';
import sample from '../data/filings.json';
import { runPipeline, toIsoDate, type CompanyStory, type InputError, type PipelineResult } from '../lib';

export type DataSource = { kind: 'sample' } | { kind: 'custom'; name: string };

interface State {
  source: DataSource;
  story: CompanyStory | null;
  /** Only set if the bundled sample itself fails, which should never happen. */
  error: InputError | null;
}

/**
 * Holds which data is on screen. All analysis happens in src/lib; this hook
 * only passes today's date as asOf and swaps the data source.
 */
export function useCompanyStory() {
  const asOf = useMemo(() => toIsoDate(new Date()), []);

  const fromSample = useCallback((): State => {
    const r = runPipeline(sample, { asOf });
    return r.ok ? { source: { kind: 'sample' }, story: r.story, error: null } : { source: { kind: 'sample' }, story: null, error: r.error };
  }, [asOf]);

  const [state, setState] = useState<State>(fromSample);
  /** The last custom load that failed, for the page-level banner. Cleared on success, reset or dismiss. */
  const [lastError, setLastError] = useState<InputError | null>(null);

  /** Runs custom text through the pipeline. On error the current page is kept. */
  const loadText = useCallback(
    (text: string, name: string): PipelineResult => {
      const r = runPipeline(text, { asOf });
      if (r.ok) {
        setState({ source: { kind: 'custom', name }, story: r.story, error: null });
        setLastError(null);
      } else {
        setLastError(r.error);
      }
      return r;
    },
    [asOf],
  );

  const resetToSample = useCallback(() => {
    setState(fromSample());
    setLastError(null);
  }, [fromSample]);

  const dismissError = useCallback(() => setLastError(null), []);

  return { ...state, asOf, lastError, loadText, resetToSample, dismissError };
}
