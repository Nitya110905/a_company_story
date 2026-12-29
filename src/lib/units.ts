import type { AccountsDetails, Filing, Issue, StepResult, Unit } from './types';
import { compareFy } from './dates';
import { toRupees } from './money';
import { makeIssue } from './copy';

const UNIT_ALIASES: Record<string, Unit> = {
  rupees: 'rupees', rupee: 'rupees', inr: 'rupees', rs: 'rupees', 'rs.': 'rupees', '₹': 'rupees',
  lakhs: 'lakhs', lakh: 'lakhs', lacs: 'lakhs', lac: 'lakhs',
  crores: 'crores', crore: 'crores', cr: 'crores', 'cr.': 'crores',
};

export function parseUnit(value: unknown): Unit | null {
  if (typeof value !== 'string') return null;
  return UNIT_ALIASES[value.trim().toLowerCase()] ?? null;
}

/** A year is flagged when it is this many times off from BOTH neighbours… */
export const OUTLIER_FACTOR = 10;
/** …while the neighbours agree with each other within this factor. */
export const MAX_NEIGHBOUR_SPREAD = 3;
/** A corrected figure must land within this factor of the neighbours' range. */
const FIT_TOLERANCE = 3;

const CANDIDATE_UNITS: Unit[] = ['rupees', 'lakhs', 'crores'];

/**
 * Looks for accounts whose figures are wildly out of line with the years on both
 * sides, the signature of a unit mislabel (S1239: "8.91 lakhs" between ₹638 L and
 * ₹1,124.6 L). When re-reading the filed number in another unit fits the
 * neighbours, that correction is attached to the record. The reported figures are
 * never changed, so the UI can show either one.
 *
 * Runs on the official series (after de-duplication and revisions). First and last
 * years have only one neighbour and are never flagged, to avoid false alarms.
 */
export function detectUnitOutliers(filings: Filing[]): StepResult {
  const series = filings
    .filter((f): f is Filing & { details: AccountsDetails; fy: string } => f.status === 'active' && f.details.kind === 'accounts' && f.fy !== null)
    .sort((a, b) => compareFy(a.fy, b.fy));

  const corrections = new Map<string, AccountsDetails['correction']>();
  const issues: Issue[] = [];

  for (let i = 1; i < series.length - 1; i++) {
    const prev = series[i - 1]!;
    const cur = series[i]!;
    const next = series[i + 1]!;

    const p = Math.abs(prev.details.reported.revenueInr);
    const c = Math.abs(cur.details.reported.revenueInr);
    const n = Math.abs(next.details.reported.revenueInr);
    if (p === 0 || c === 0 || n === 0) continue;

    const lo = Math.min(p, n);
    const hi = Math.max(p, n);
    if (hi / lo > MAX_NEIGHBOUR_SPREAD) continue;

    const direction = c * OUTLIER_FACTOR <= lo ? 'low' : c >= hi * OUTLIER_FACTOR ? 'high' : null;
    if (!direction) continue;

    const d = cur.details;
    let suggested: Unit | null = null;
    for (const unit of CANDIDATE_UNITS) {
      if (unit === d.unit) continue;
      const r = toRupees(d.revenueAsFiled, unit);
      if (r !== null && Math.abs(r) >= lo / FIT_TOLERANCE && Math.abs(r) <= hi * FIT_TOLERANCE) {
        suggested = unit;
        break;
      }
    }

    const base = { recordIds: [cur.id], fy: cur.fy };
    const revenue = suggested ? toRupees(d.revenueAsFiled, suggested) : null;
    const profit = suggested ? toRupees(d.profitAsFiled, suggested) : null;

    if (suggested && revenue !== null && profit !== null) {
      const corrected = { revenueInr: revenue, profitInr: profit };
      corrections.set(cur.key, { unit: suggested, money: corrected });
      issues.push(
        makeIssue('UNIT_SUSPECTED', base, {
          fy: cur.fy,
          unitAsFiled: d.unit,
          suggestedUnit: suggested,
          revenueAsFiled: d.revenueAsFiled,
          profitAsFiled: d.profitAsFiled,
          reported: d.reported,
          corrected,
          prevFy: prev.fy,
          nextFy: next.fy,
          prevRevenueInr: p,
          nextRevenueInr: n,
          direction,
        }),
      );
    } else {
      issues.push(
        makeIssue('FIGURE_OUTLIER', base, { fy: cur.fy, revenueInr: d.reported.revenueInr, prevFy: prev.fy, nextFy: next.fy }),
      );
    }
  }

  const out = filings.map((f): Filing => {
    const correction = corrections.get(f.key);
    if (!correction || f.details.kind !== 'accounts') return f;
    return { ...f, details: { ...f.details, correction } };
  });
  return { filings: out, issues };
}
