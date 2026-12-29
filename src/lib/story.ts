import type {
  ChartPoint,
  CoverageRow,
  Filing,
  FinancialView,
  Issue,
  Kpis,
  Money,
  Severity,
  TimelineEvent,
  YearFinancials,
  YearStory,
} from './types';
import { SEVERITY_ORDER } from './types';
import { compareFy, compareIso, fyLabel, fyRange, fyShortLabel, fyStartDate, fyStartYear, wholeYearsBetween } from './dates';
import { boardChangeTitle, disputedRepaymentText, eventText, summarySentence, yearHeadline } from './copy';

const live = (f: Filing) => f.status === 'active' || f.status === 'conflicting';

/** The figures to display for a year, for the corrected (default) or as-filed view. Null when missing. */
export function pickMoney(fin: YearFinancials, view: FinancialView = 'corrected'): Money | null {
  if (fin.status === 'missing') return null;
  return view === 'corrected' ? (fin.corrected ?? fin.reported) : fin.reported;
}

export function mostSevere(severities: Severity[]): Severity | null {
  for (const s of SEVERITY_ORDER) if (severities.includes(s)) return s;
  return null;
}

const MISSING: YearFinancials = { status: 'missing', recordId: null, unitAsFiled: null, reported: null, corrected: null, revisions: [] };

function yearFinancials(rec: Filing | undefined): YearFinancials {
  if (!rec || rec.details.kind !== 'accounts') return MISSING;
  const d = rec.details;
  return {
    status: d.correction ? 'corrected' : d.revisions.length ? 'revised' : 'reported',
    recordId: rec.id,
    unitAsFiled: d.unit,
    reported: d.reported,
    corrected: d.correction?.money ?? null,
    revisions: d.revisions,
  };
}

export interface StoryInput {
  company: string;
  filings: Filing[];
  issues: Issue[];
  coverage: CoverageRow[];
  incorporatedOn: string | null;
  firstFy: string | null;
  /** Repayment id → loan registration id (impossible dates). */
  disputedRepayments: Map<string, string>;
}

/** Builds timeline events for one year: board changes on the same day are merged, disputed repayments sit under their loan. */
function buildEvents(yearFilings: Filing[], all: Filing[], input: StoryInput, issuesFor: (ids: string[]) => Issue[]): TimelineEvent[] {
  const eventsSource = yearFilings
    .filter((f) => f.kind !== 'accounts' && f.kind !== 'annual_return' && !input.disputedRepayments.has(f.id))
    .sort((a, b) => compareIso(a.filed, b.filed) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const events: TimelineEvent[] = [];
  const consumed = new Set<string>();

  const finish = (e: Omit<TimelineEvent, 'issueIds' | 'severity'>): TimelineEvent => {
    const ids = [...e.recordIds, ...e.related.map((r) => r.recordId)];
    const related = issuesFor(ids);
    return { ...e, issueIds: related.map((i) => i.id), severity: mostSevere(related.map((i) => i.severity)) };
  };

  for (const f of eventsSource) {
    if (consumed.has(f.key)) continue;

    if (f.kind === 'director_joined' || f.kind === 'director_left') {
      const sameDay = eventsSource.filter(
        (g) => (g.kind === 'director_joined' || g.kind === 'director_left') && g.filed === f.filed && !consumed.has(g.key),
      );
      if (sameDay.length > 1) {
        sameDay.forEach((g) => consumed.add(g.key));
        const names = (k: 'director_joined' | 'director_left') =>
          sameDay.map((g) => g.details).flatMap((d) => (d.kind === k ? [d.name ?? 'A director'] : []));
        events.push(
          finish({
            key: `board:${f.filed}`,
            date: f.filed,
            kind: 'board_change',
            recordIds: sameDay.map((g) => g.id),
            title: boardChangeTitle(names('director_joined'), names('director_left')),
            detail: null,
            related: [],
          }),
        );
        continue;
      }
    }

    consumed.add(f.key);
    const related: TimelineEvent['related'] = [];
    if (f.kind === 'loan_registered') {
      for (const [repId, loanId] of input.disputedRepayments) {
        if (loanId !== f.id) continue;
        const rep = all.find((g) => g.id === repId && g.status === 'active');
        if (rep) related.push({ recordId: rep.id, text: disputedRepaymentText(rep.filed), severity: 'conflict' });
      }
    }
    const { title, detail } = eventText(f);
    events.push(finish({ key: f.key, date: f.filed, kind: f.kind, recordIds: [f.id], title, detail, related }));
  }
  return events;
}

export function buildYearlyStory(input: StoryInput): YearStory[] {
  const { filings, issues, coverage, firstFy, incorporatedOn } = input;
  const liveFilings = filings.filter(live);
  if (!firstFy) return [];

  // Run to the latest year with any record, or the latest year with a gap to show.
  const candidates = [
    ...liveFilings.map((f) => f.fy).filter((fy): fy is string => fy !== null),
    ...coverage.filter((r) => r.accounts.status === 'missing' || r.annualReturn.status === 'missing').map((r) => r.fy),
  ];
  const lastFy = candidates.reduce((m, fy) => (compareFy(fy, m) > 0 ? fy : m), firstFy);

  const issuesFor = (ids: string[]) => issues.filter((i) => i.recordIds.some((r) => ids.includes(r)));

  const years: YearStory[] = [];
  let prev: { fy: string; corrected: Money; asFiled: Money } | null = null;

  for (const fy of fyRange(firstFy, lastFy)) {
    const inYear = liveFilings.filter((f) => f.fy === fy);
    const accounts = inYear.find((f) => f.kind === 'accounts' && f.status === 'active');
    const annualReturn = inYear.find((f) => f.kind === 'annual_return' && f.status === 'active');
    const financials = yearFinancials(accounts);
    const isPartial = !!incorporatedOn && fy === firstFy && incorporatedOn !== fyStartDate(fy);
    const row = coverage.find((r) => r.fy === fy) ?? null;

    const corrected = pickMoney(financials, 'corrected');
    const asFiled = pickMoney(financials, 'asFiled');
    const yearsBack = prev ? fyStartYear(fy) - fyStartYear(prev.fy) : 0;
    const headline = yearHeadline({ money: corrected, prev: prev && { fy: prev.fy, money: prev.corrected, yearsBack }, isPartial });
    const headlineAsFiled = yearHeadline({ money: asFiled, prev: prev && { fy: prev.fy, money: prev.asFiled, yearsBack }, isPartial });

    const recordIds = inYear.map((f) => f.id);
    const yearIssues = issues.filter((i) => i.fy === fy || i.recordIds.some((r) => recordIds.includes(r)));

    years.push({
      fy,
      label: fyLabel(fy),
      shortLabel: fyShortLabel(fy),
      isPartial,
      financials,
      accounts: row?.accounts ?? null,
      annualReturn: row?.annualReturn ?? null,
      shareholders: annualReturn?.details.kind === 'annual_return' ? annualReturn.details.shareholders : null,
      events: buildEvents(inYear, filings, input, issuesFor),
      headline,
      headlineAsFiled: headlineAsFiled === headline ? null : headlineAsFiled,
      issueIds: [...new Set(yearIssues.map((i) => i.id))],
    });

    if (corrected && asFiled) prev = { fy, corrected, asFiled };
  }
  return years;
}

/** One point per year, gaps as null (never 0) so the chart can break the line. */
export function buildChartSeries(years: YearStory[]): ChartPoint[] {
  return years.map((y) => {
    const c = pickMoney(y.financials, 'corrected');
    const a = pickMoney(y.financials, 'asFiled');
    return {
      fy: y.fy,
      label: y.label,
      shortLabel: y.shortLabel,
      status: y.financials.status,
      isPartial: y.isPartial,
      revenueInr: c?.revenueInr ?? null,
      profitInr: c?.profitInr ?? null,
      revenueAsFiledInr: a?.revenueInr ?? null,
      profitAsFiledInr: a?.profitInr ?? null,
    };
  });
}

/** Board at the end of the records: incorporation directors, then joins and departures in date order. */
export function currentDirectors(filings: Filing[]): string[] {
  const board = new Map<string, string>();
  const ordered = filings.filter((f) => f.status === 'active').sort((a, b) => compareIso(a.filed, b.filed));
  for (const f of ordered) {
    const d = f.details;
    if (d.kind === 'incorporation') d.directors.forEach((n) => board.set(n.toLowerCase(), n));
    else if (d.kind === 'director_joined' && d.name) board.set(d.name.toLowerCase(), d.name);
    else if (d.kind === 'director_left' && d.name) board.delete(d.name.toLowerCase());
  }
  return [...board.values()];
}

/** KPIs always use corrected figures, so the summary never describes a unit typo as a collapse. */
export function buildKpis(
  years: YearStory[],
  coverage: CoverageRow[],
  filings: Filing[],
  issuesToReview: number,
  dates: { incorporatedOn: string | null; asOf: string | null } = { incorporatedOn: null, asOf: null },
): Kpis {
  const reported = years
    .map((y) => ({ fy: y.fy, money: pickMoney(y.financials, 'corrected') }))
    .filter((y): y is { fy: string; money: Money } => y.money !== null);
  const latest = reported[reported.length - 1] ?? null;

  let growth: Kpis['growth'] = null;
  if (latest) {
    const base = reported.find((y) => fyStartYear(y.fy) === fyStartYear(latest.fy) - 3);
    if (base && base.money.revenueInr > 0 && latest.money.revenueInr >= 0) {
      growth = { fromFy: base.fy, toFy: latest.fy, multiple: latest.money.revenueInr / base.money.revenueInr };
    }
  }

  let profitStreak = 0;
  for (let i = reported.length - 1; i >= 0 && reported[i]!.money.profitInr > 0; i--) profitStreak++;

  const shareholderYears = years.filter((y) => y.shareholders !== null);
  const lastShare = shareholderYears[shareholderYears.length - 1];

  return {
    latestFy: latest?.fy ?? null,
    yearsActive:
      dates.incorporatedOn && dates.asOf ? Math.max(0, wholeYearsBetween(dates.incorporatedOn, dates.asOf)) : null,
    latestRevenueInr: latest?.money.revenueInr ?? null,
    latestProfitInr: latest?.money.profitInr ?? null,
    marginPct:
      latest && latest.money.revenueInr > 0
        ? Math.round((latest.money.profitInr / latest.money.revenueInr) * 1000) / 10
        : null,
    growth,
    profitableYears: reported.filter((y) => y.money.profitInr > 0).length,
    reportedYears: reported.length,
    profitStreak,
    accountsFound: coverage.filter((r) => r.accounts.status === 'found').length,
    accountsExpected: coverage.filter((r) => r.accounts.status === 'found' || r.accounts.status === 'missing').length,
    annualReturnsNotFound: coverage.filter((r) => r.annualReturn.status === 'missing').length,
    issuesToReview,
    currentDirectors: currentDirectors(filings),
    latestShareholders: lastShare ? { fy: lastShare.fy, count: lastShare.shareholders! } : null,
  };
}

export function buildSummarySentence(company: string, years: YearStory[], kpis: Kpis, coverage: CoverageRow[]): string {
  const withMoney = years.filter((y) => pickMoney(y.financials) !== null);
  const first = withMoney[0];
  const last = withMoney[withMoney.length - 1];
  return summarySentence({
    company,
    first: first ? { fy: first.fy, revenueInr: pickMoney(first.financials)!.revenueInr, isPartial: first.isPartial } : null,
    latest: last ? { fy: last.fy, revenueInr: pickMoney(last.financials)!.revenueInr } : null,
    profitableYears: kpis.profitableYears,
    reportedYears: kpis.reportedYears,
    profitStreak: kpis.profitStreak,
    missingFys: coverage.filter((r) => r.accounts.status === 'missing').map((r) => r.fy),
  });
}
