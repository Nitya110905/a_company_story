import type { Filing, Issue, StepResult } from './types';
import { fyOf, prevFy } from './dates';
import { makeIssue } from './copy';

/** Annual filings report on the year before the one they are filed in. */
const REPORTS_ON_PREVIOUS_YEAR = new Set<Filing['kind']>(['accounts', 'annual_return']);

/**
 * Fills in `fy` for records that have none (financial_year: null).
 *
 * - One-off events (incorporation, share allotment, loans, director changes) get the
 *   April–March year of their filing date. This is expected, not an error.
 * - Accounts / annual returns with no year get the year *before* their filing
 *   date's year, since they're filed after the year ends. That's an assumption, so
 *   it's flagged as "adjusted".
 */
export function deriveFinancialYears(filings: Filing[]): StepResult {
  const derivedEvents: string[] = [];
  const derivedAnnual: string[] = [];

  const out = filings.map((f): Filing => {
    if (f.fy !== null) return f;
    const filingFy = fyOf(f.filed);
    const annual = REPORTS_ON_PREVIOUS_YEAR.has(f.kind);
    if (f.status === 'active') (annual ? derivedAnnual : derivedEvents).push(f.id);
    return { ...f, fy: annual ? prevFy(filingFy) : filingFy, fySource: 'derived' };
  });

  const issues: Issue[] = [];
  if (derivedEvents.length) {
    issues.push(makeIssue('FY_DERIVED', { recordIds: derivedEvents }, { annual: false, count: derivedEvents.length }));
  }
  if (derivedAnnual.length) {
    issues.push(
      makeIssue('FY_DERIVED', { recordIds: derivedAnnual, severity: 'adjusted' }, { annual: true, count: derivedAnnual.length }),
    );
  }
  return { filings: out, issues };
}

/**
 * Notes dates that weren't written as YYYY-MM-DD. Runs after de-duplication, so a
 * duplicate copy (like the second S1081) is reported once as a duplicate, not
 * twice. Ambiguous dates (e.g. 05/06/2019) are flagged as "adjusted".
 */
export function dateFormatIssues(filings: Filing[]): StepResult {
  const issues: Issue[] = [];
  for (const f of filings) {
    if (f.status !== 'active' && f.status !== 'conflicting') continue;
    if (f.dateFormat === 'iso') continue;
    const params = { asGiven: f.filedAsGiven, iso: f.filed };
    // Conflicting copies share an id, so the key keeps issue ids unique.
    const base = { recordIds: [f.id], fy: f.fy, idSuffix: f.key !== f.id ? f.key : undefined };
    issues.push(
      f.dateAmbiguous ? makeIssue('DATE_AMBIGUOUS', base, params) : makeIssue('DATE_FORMAT_NORMALIZED', base, params),
    );
  }
  return { filings, issues };
}
