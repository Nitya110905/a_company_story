import { formatDate, formatINR, formatMultiple, fyLabel, type CompanyStory } from '../../lib';
import { KpiTile } from './KpiTile';
import { PencilIcon } from '../ui/Icons';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The 60-second story: one plain-English paragraph and five KPI tiles. */
export function Summary({ story }: { story: CompanyStory }) {
  const k = story.summary.kpis;
  const { counts } = story.dataQualityReport;
  const latest = k.latestFy ? fyLabel(k.latestFy) : null;
  const correctedYears = story.yearlyStory.filter((y) => y.financials.status === 'corrected');

  const issueParts = [
    counts.conflict && plural(counts.conflict, 'disagreement'),
    counts.error && `${plural(counts.error, 'record')} we couldn't read`,
    counts.adjusted && plural(counts.adjusted, 'correction'),
    counts.missing && plural(counts.missing, 'gap in the records', 'gaps in the records'),
  ].filter(Boolean);

  return (
    <section aria-labelledby="summary-heading">
      <h2 id="summary-heading" className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
        The 60-second story
      </h2>
      <p className="mt-3 max-w-[68ch] text-lg leading-relaxed text-pretty text-slate-800 sm:text-xl sm:leading-relaxed">
        {story.summary.sentence}
      </p>

      <dl className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <KpiTile
          label="Latest revenue"
          value={k.latestRevenueInr !== null ? formatINR(k.latestRevenueInr) : '—'}
          detail={
            latest ? (
              <>
                {latest}
                {k.growth && <> · {formatMultiple(k.growth.multiple)} since {fyLabel(k.growth.fromFy)}</>}
              </>
            ) : (
              'No accounts yet'
            )
          }
        />
        <KpiTile
          label={k.latestProfitInr !== null && k.latestProfitInr < 0 ? 'Latest loss' : 'Latest profit'}
          value={k.latestProfitInr !== null ? formatINR(k.latestProfitInr) : '—'}
          detail={latest ?? 'No accounts yet'}
        />
        <KpiTile
          label="Profit margin"
          value={k.marginPct !== null ? `${k.marginPct}%` : '—'}
          detail={latest ? `Profit ÷ revenue, ${latest}` : 'Needs revenue figures'}
        />
        <KpiTile
          label="Years active"
          value={k.yearsActive !== null ? plural(k.yearsActive, 'year') : '—'}
          detail={
            <>
              {story.incorporatedOn ? `Since ${formatDate(story.incorporatedOn)}` : 'Incorporation date not in data'}
              {k.accountsExpected > 0 && (
                <>
                  {' '}
                  <br />
                  Accounts found for {k.accountsFound} of {k.accountsExpected} years
                </>
              )}
            </>
          }
        />
        <KpiTile
          label="Data issues flagged"
          value={String(k.issuesToReview)}
          tone={k.issuesToReview > 0 ? 'attention' : 'default'}
          className="col-span-2 sm:col-span-1"
          detail={
            <>
              {issueParts.length ? issueParts.join(' · ') : 'Nothing needs review'}
              {k.issuesToReview > 0 && (
                <>
                  {' '}
                  <a href="#data-quality" className="mt-1 inline-flex min-h-9 items-center font-medium text-blue-700 hover:underline">
                    Review what we found →
                  </a>
                </>
              )}
            </>
          }
        />
      </dl>

      {correctedYears.length > 0 && (
        <p className="mt-4 flex items-start gap-2 text-sm text-slate-600">
          <PencilIcon className="mt-0.5 size-4 shrink-0 text-adjusted" />
          <span>
            {correctedYears.map((y) => y.label).join(', ')} {correctedYears.length === 1 ? 'appears' : 'appear'} to have been
            filed in the wrong unit, so we show the corrected figures. Turn on{' '}
            <strong className="font-medium text-slate-800">Show as filed</strong> on the chart to see them exactly as written.
          </span>
        </p>
      )}
    </section>
  );
}
