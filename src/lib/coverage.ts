import type { CoverageCell, CoverageRow, Filing, Issue } from './types';
import { compareFy, compareIso, fyOf, fyRange, fyStartYear, prevFy } from './dates';
import { activityPhrase, makeIssue } from './copy';

/**
 * Standard deadlines, ignoring extensions: AGM by 30 Sep, accounts within 30 days
 * (≈ 30 Oct), annual return within 60 days (≈ 29 Nov). Real deadlines can be later
 * (first AGM, MCA extensions such as COVID-era relief), so these are only used to
 * decide whether a filing could be due yet. We never label anything "late".
 */
export function standardDeadlines(fy: string): { accounts: string; annualReturn: string } {
  const end = fyStartYear(fy) + 1;
  return { accounts: `${end}-10-30`, annualReturn: `${end}-11-29` };
}

const counts = (f: Filing) => f.status === 'active' || f.status === 'conflicting';

export interface CoverageInput {
  /** First financial year the company existed in. */
  firstFy: string | null;
  /** Date the page is "as of" (ISO). */
  asOf: string;
}

/**
 * Builds the filing checklist: for every completed financial year, are accounts
 * and an annual return in our records?
 *
 *   found        – in our records
 *   missing      – due, and within the years our data reports on, but not found
 *   awaited      – due, but later than any year our data reports on
 *   not_yet_due  – the standard deadline is after the as-of date
 */
export function buildCoverage(filings: Filing[], input: CoverageInput): { coverage: CoverageRow[]; issues: Issue[] } {
  const { firstFy, asOf } = input;
  const live = filings.filter(counts);
  if (!firstFy) return { coverage: [], issues: [] };

  const lastCompletedFy = prevFy(fyOf(asOf));
  if (compareFy(firstFy, lastCompletedFy) > 0) return { coverage: [], issues: [] };

  const annual = live.filter((f) => (f.kind === 'accounts' || f.kind === 'annual_return') && f.fy);
  const lastDataFy = annual.reduce<string | null>((m, f) => (!m || compareFy(f.fy!, m) > 0 ? f.fy! : m), null);
  const latestFiled = live.reduce<string | null>((m, f) => (!m || compareIso(f.filed, m) > 0 ? f.filed : m), null);

  const find = (kind: Filing['kind'], fy: string) =>
    live.find((f) => f.kind === kind && f.fy === fy && f.status === 'active') ??
    live.find((f) => f.kind === kind && f.fy === fy) ??
    null;

  const cell = (kind: Filing['kind'], fy: string, dueBy: string): CoverageCell => {
    const rec = find(kind, fy);
    if (rec) return { status: 'found', recordId: rec.id, dueBy };
    if (compareIso(dueBy, asOf) > 0) return { status: 'not_yet_due', recordId: null, dueBy };
    if (lastDataFy && compareFy(fy, lastDataFy) <= 0) return { status: 'missing', recordId: null, dueBy };
    if (!lastDataFy) return { status: 'missing', recordId: null, dueBy };
    return { status: 'awaited', recordId: null, dueBy };
  };

  const coverage: CoverageRow[] = fyRange(firstFy, lastCompletedFy).map((fy) => {
    const due = standardDeadlines(fy);
    return { fy, accounts: cell('accounts', fy, due.accounts), annualReturn: cell('annual_return', fy, due.annualReturn) };
  });

  const issues: Issue[] = [];
  const accountsFound = coverage.filter((r) => r.accounts.status === 'found').map((r) => r.fy);

  for (const row of coverage) {
    if (row.accounts.status !== 'missing') continue;
    const evidence = live
      .filter((f) => f.fy === row.fy && f.kind !== 'accounts' && f.status === 'active')
      .sort((a, b) => compareIso(a.filed, b.filed))[0];
    const before = accountsFound.filter((fy) => compareFy(fy, row.fy) < 0).pop() ?? null;
    const hasLater = accountsFound.some((fy) => compareFy(fy, row.fy) > 0);
    issues.push(
      makeIssue('MISSING_ACCOUNTS', { fy: row.fy }, {
        fy: row.fy,
        activity: evidence ? activityPhrase(evidence) : null,
        comparedWith: hasLater ? before : null,
      }),
    );
  }

  const missingReturns = coverage.filter((r) => r.annualReturn.status === 'missing').map((r) => r.fy);
  if (missingReturns.length) {
    issues.push(makeIssue('MISSING_ANNUAL_RETURNS', { idSuffix: missingReturns.join(',') }, { fys: missingReturns }));
  }

  for (const row of coverage) {
    const due: { what: string; dueBy: string }[] = [];
    if (row.accounts.status === 'awaited') due.push({ what: 'accounts', dueBy: row.accounts.dueBy });
    if (row.annualReturn.status === 'awaited') due.push({ what: 'annual return', dueBy: row.annualReturn.dueBy });
    if (!due.length || !latestFiled) continue;
    issues.push(makeIssue('FILINGS_AWAITED', { fy: row.fy }, { fy: row.fy, due, latestFiled }));
  }

  return { coverage, issues };
}
