import type { Filing, Issue, LoanSummary } from './types';
import { compareIso, fyEndDate } from './dates';
import { makeIssue } from './copy';

type LoanFiling = Filing & { details: { kind: 'loan_registered' | 'loan_repaid'; lender: string | null; amountInr: number | null } };

const isLoan = (kind: 'loan_registered' | 'loan_repaid') => (f: Filing): f is LoanFiling =>
  f.status === 'active' && f.details.kind === kind;

const sameLoan = (a: LoanFiling, b: LoanFiling) =>
  (a.details.lender ?? '').trim().toLowerCase() === (b.details.lender ?? '').trim().toLowerCase() &&
  a.details.amountInr === b.details.amountInr;

export interface ChronologyResult {
  loans: LoanSummary[];
  issues: Issue[];
  /** Repayment id → loan registration id, for repayments with an impossible date. */
  disputedRepayments: Map<string, string>;
}

/**
 * Pairs repayments with loans (same lender and amount) and checks dates make sense:
 * - a repayment dated before its loan was registered (S1190 vs S1102) → conflict;
 *   both records flagged, loan status "unclear", nothing silently re-dated
 * - accounts or annual returns dated before their financial year ended → conflict
 * - any filing dated before incorporation → conflict
 */
export function checkChronology(filings: Filing[], incorporatedOn: string | null): ChronologyResult {
  const issues: Issue[] = [];
  const registrations = filings.filter(isLoan('loan_registered')).sort((a, b) => compareIso(a.filed, b.filed));
  const repayments = filings.filter(isLoan('loan_repaid')).sort((a, b) => compareIso(a.filed, b.filed));

  const loans = new Map<string, LoanSummary>(
    registrations.map((r) => [
      r.id,
      {
        registeredId: r.id,
        repaidIds: [],
        lender: r.details.lender,
        amountInr: r.details.amountInr,
        registeredOn: r.filed,
        repaidOn: null,
        status: 'no_repayment_recorded',
      },
    ]),
  );
  const orphanLoans: LoanSummary[] = [];
  const disputedRepayments = new Map<string, string>();
  const used = new Set<string>();

  for (const rep of repayments) {
    const candidates = registrations.filter((r) => !used.has(r.id) && sameLoan(r, rep));
    // Prefer a loan registered on or before the repayment; otherwise the earliest match.
    const valid = candidates.filter((r) => compareIso(r.filed, rep.filed) <= 0).pop();
    const match = valid ?? candidates[0];

    if (!match) {
      orphanLoans.push({
        registeredId: null,
        repaidIds: [rep.id],
        lender: rep.details.lender,
        amountInr: rep.details.amountInr,
        registeredOn: null,
        repaidOn: rep.filed,
        status: 'repaid',
      });
      issues.push(
        makeIssue('REPAYMENT_WITHOUT_LOAN', { recordIds: [rep.id], fy: rep.fy }, {
          lender: rep.details.lender,
          amountInr: rep.details.amountInr,
          repaidOn: rep.filed,
        }),
      );
      continue;
    }

    used.add(match.id);
    const loan = loans.get(match.id)!;
    loan.repaidIds.push(rep.id);
    loan.repaidOn = rep.filed;

    if (valid) {
      loan.status = 'repaid';
    } else {
      loan.status = 'unclear';
      disputedRepayments.set(rep.id, match.id);
      issues.push(
        makeIssue('LOAN_REPAID_BEFORE_REGISTERED', { recordIds: [match.id, rep.id], fy: match.fy }, {
          lender: match.details.lender,
          amountInr: match.details.amountInr,
          registeredOn: match.filed,
          repaidOn: rep.filed,
        }),
      );
    }
  }

  for (const f of filings) {
    if (f.status !== 'active' && f.status !== 'conflicting') continue;
    const idSuffix = f.key !== f.id ? f.key : undefined; // conflicting copies share an id
    if ((f.kind === 'accounts' || f.kind === 'annual_return') && f.fy && f.fySource === 'reported') {
      if (compareIso(f.filed, fyEndDate(f.fy)) <= 0) {
        issues.push(makeIssue('FILED_BEFORE_YEAR_END', { recordIds: [f.id], fy: f.fy, idSuffix }, { form: f.form, fy: f.fy, filed: f.filed }));
      }
    }
    if (incorporatedOn && f.kind !== 'incorporation' && compareIso(f.filed, incorporatedOn) < 0) {
      issues.push(
        makeIssue('EVENT_BEFORE_INCORPORATION', { recordIds: [f.id], fy: f.fy, idSuffix }, { form: f.form, filed: f.filed, incorporatedOn }),
      );
    }
  }

  return { loans: [...loans.values(), ...orphanLoans], issues, disputedRepayments };
}
