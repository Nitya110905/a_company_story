import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { clip, type FinancialView } from './lib';
import { useCompanyStory } from './hooks/useCompanyStory';
import { Header } from './components/layout/Header';
import { Banners } from './components/layout/Banners';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { Summary } from './components/summary/Summary';
import { ChartSkeleton } from './components/chart/ChartSkeleton';
import { Timeline } from './components/timeline/Timeline';
import { IssuesPanel } from './components/issues/IssuesPanel';
import { RawFilings, type FocusRequest } from './components/raw/RawFilings';
import { DataSourceDrawer } from './components/loader/DataSourceDrawer';

// Recharts is most of the bundle, so the chart loads in its own file after the page appears.
const FinancialsChart = lazy(() =>
  import('./components/chart/FinancialsChart').then((m) => ({ default: m.FinancialsChart })),
);

export default function App() {
  const { story, error, source, lastError, loadText, resetToSample, dismissError } = useCompanyStory();
  /** One switch state shared by the chart, the timeline and the S1239 issue card. */
  const [view, setView] = useState<FinancialView>('corrected');
  const [loaderOpen, setLoaderOpen] = useState(false);
  const [focus, setFocus] = useState<FocusRequest>(null);

  // New data always starts in the corrected view.
  useEffect(() => setView('corrected'), [story]);

  useEffect(() => {
    if (story) document.title = `${clip(story.company, 60)} · A company's story · FileSure`;
  }, [story]);

  const closeLoader = useCallback(() => setLoaderOpen(false), []);
  const openLoader = useCallback(() => setLoaderOpen(true), []);
  // A nonce makes repeated clicks on the same target re-trigger the scroll.
  const showFiling = useCallback((id: string) => setFocus({ kind: 'filing', id, nonce: Date.now() }), []);
  const showFilingRow = useCallback((key: string) => setFocus({ kind: 'filingKey', id: key, nonce: Date.now() }), []);
  const showIssue = useCallback((id: string) => setFocus({ kind: 'issue', id, nonce: Date.now() }), []);
  const showIssues = useCallback(() => document.getElementById('data-quality')?.scrollIntoView({ behavior: 'smooth' }), []);

  if (!story) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="text-xl font-semibold">{error?.title ?? 'Something went wrong'}</h1>
        <p className="mt-2 text-slate-600">{error?.message}</p>
      </main>
    );
  }

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>
      <Header story={story} source={source} onOpenLoader={openLoader} />

      <main id="main" className="mx-auto max-w-[1120px] space-y-10 px-4 py-8 sm:space-y-12 sm:px-6 sm:py-10 lg:px-8">
        {(lastError || story.dataQualityReport.rejected.length > 0) && (
          <div className="space-y-3">
            <Banners
              story={story}
              source={source}
              lastError={lastError}
              loaderOpen={loaderOpen}
              onOpenLoader={openLoader}
              onDismissError={dismissError}
              onShowIssues={showIssues}
            />
          </div>
        )}

        <div id="summary" className="scroll-mt-4">
          <ErrorBoundary name="the summary" resetKey={story}>
            <Summary story={story} />
          </ErrorBoundary>
        </div>
        <div id="financials" className="scroll-mt-4">
          <ErrorBoundary name="the chart" resetKey={story}>
            <Suspense fallback={<ChartSkeleton />}>
              <FinancialsChart story={story} view={view} onViewChange={setView} />
            </Suspense>
          </ErrorBoundary>
        </div>
        <div id="story" className="scroll-mt-4">
          <ErrorBoundary name="the year-by-year story" resetKey={story}>
            <Timeline story={story} view={view} onShowFiling={showFilingRow} onShowIssue={showIssue} />
          </ErrorBoundary>
        </div>
        <div id="data-quality" className="scroll-mt-4">
          <ErrorBoundary name="the data quality panel" resetKey={story}>
            <IssuesPanel story={story} view={view} onViewChange={setView} onShowFiling={showFiling} focus={focus} />
          </ErrorBoundary>
        </div>
        <div id="filings" className="scroll-mt-4">
          <ErrorBoundary name="the filings table" resetKey={story}>
            <RawFilings story={story} focus={focus} onShowIssue={showIssue} />
          </ErrorBoundary>
        </div>
      </main>

      <footer className="border-t border-slate-200">
        <div className="mx-auto max-w-[1120px] space-y-1 px-4 py-8 text-xs leading-relaxed text-slate-500 sm:px-6 lg:px-8">
          {source.kind === 'sample' && <p>Sample data: this company and every figure are made up.</p>}
          <p>
            Built from company filings. "Not found" means not in our records, not that it wasn't filed. For information only, not
            legal or financial advice. Verify on the MCA portal before relying on any filing.
          </p>
        </div>
      </footer>

      <DataSourceDrawer open={loaderOpen} onClose={closeLoader} onLoad={loadText} onReset={resetToSample} />
    </>
  );
}
