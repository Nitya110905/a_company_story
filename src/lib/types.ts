/**
 * Shared types for the data layer.
 *
 * Every pipeline step is a pure function. Steps that work on filings follow the
 * StepResult contract: they take filings and return new filings plus issues,
 * and never mutate their input.
 */

// ── Severity & issues ────────────────────────────────────────────────────────

/** How the UI should treat an issue. Order matters: most serious first. */
export type Severity = 'conflict' | 'error' | 'adjusted' | 'missing' | 'info';

export const SEVERITY_ORDER: readonly Severity[] = ['conflict', 'error', 'adjusted', 'missing', 'info'];

export type IssueCode =
  // document / record level
  | 'MISSING_COMPANY_NAME'
  | 'NO_FILINGS'
  | 'RECORD_REJECTED'
  | 'UNKNOWN_FORM'
  // dates
  | 'DATE_FORMAT_NORMALIZED'
  | 'DATE_AMBIGUOUS'
  // duplicates & revisions
  | 'DUPLICATE_MERGED'
  | 'DUPLICATE_CONFLICT'
  | 'REVISION_SUPERSEDED'
  // units
  | 'UNIT_SUSPECTED'
  | 'FIGURE_OUTLIER'
  // financial years & coverage
  | 'FY_DERIVED'
  | 'PARTIAL_FIRST_YEAR'
  | 'MISSING_ACCOUNTS'
  | 'MISSING_ANNUAL_RETURNS'
  | 'FILINGS_AWAITED'
  // chronology
  | 'LOAN_REPAID_BEFORE_REGISTERED'
  | 'REPAYMENT_WITHOUT_LOAN'
  | 'FILED_BEFORE_YEAR_END'
  | 'EVENT_BEFORE_INCORPORATION';

export interface Issue {
  /** Stable id, unique within one pipeline run. */
  id: string;
  code: IssueCode;
  severity: Severity;
  /** Financial year the issue belongs to, if any. */
  fy: string | null;
  /** Filing ids the issue is about (may be empty for document-level issues). */
  recordIds: string[];
  /** Plain-English copy, ready to show on the page. */
  title: string;
  explanation: string;
  /** "Why it matters" line, for a non-technical reader. */
  impact: string;
  /** "What we did" line. */
  action: string;
  /** Structured facts behind the copy, for tooltips, toggles and tests. */
  data: Record<string, unknown>;
}

// ── Input errors (fatal: nothing can be shown) ──────────────────────────────

export type InputErrorCode =
  | 'EMPTY_INPUT'
  | 'INPUT_TOO_LARGE'
  | 'INVALID_JSON'
  | 'NOT_AN_OBJECT'
  | 'MISSING_FIELD'
  | 'INVALID_FIELD'
  | 'INTERNAL_ERROR';

export interface InputError {
  code: InputErrorCode;
  /** Short heading, e.g. "This isn't valid JSON". */
  title: string;
  /** One or two plain-English sentences. */
  message: string;
  /** Optional suggestion for fixing it. */
  hint: string | null;
  /** JSON path of the offending field, e.g. "filings". */
  path: string | null;
  /** 1-based position for INVALID_JSON, when it can be found. */
  line: number | null;
  column: number | null;
  /** Raw engine message, for a "technical details" disclosure. */
  detail: string | null;
}

// ── Money & units ───────────────────────────────────────────────────────────

export type Unit = 'rupees' | 'lakhs' | 'crores';

/** Revenue and profit in whole rupees. */
export interface Money {
  revenueInr: number;
  profitInr: number;
}

// ── Filings ─────────────────────────────────────────────────────────────────

export type FilingKind =
  | 'incorporation'
  | 'accounts'
  | 'annual_return'
  | 'share_allotment'
  | 'loan_registered'
  | 'loan_repaid'
  | 'director_left'
  | 'director_joined'
  | 'other';

export interface RevisionRecord {
  /** Id of the superseded filing. */
  id: string;
  filed: string;
  reported: Money;
  /** Official (revised) minus this superseded filing. */
  delta: Money;
}

export interface UnitCorrection {
  /** The unit we believe was intended. */
  unit: Unit;
  money: Money;
}

export interface AccountsDetails {
  kind: 'accounts';
  /** Unit as written in the filing. */
  unit: Unit;
  revenueAsFiled: number;
  profitAsFiled: number;
  /** The filed figures converted with the filed unit. Never altered. */
  reported: Money;
  /** Set only when a unit mislabel is suspected. */
  correction: UnitCorrection | null;
  /** Earlier filings for the same year that this one replaced. */
  revisions: RevisionRecord[];
}

export type FilingDetails =
  | { kind: 'incorporation'; directors: string[]; capitalInr: number | null }
  | AccountsDetails
  | { kind: 'annual_return'; shareholders: number | null }
  | { kind: 'share_allotment'; shares: number | null; raisedInr: number | null }
  | { kind: 'loan_registered' | 'loan_repaid'; lender: string | null; amountInr: number | null }
  | { kind: 'director_left' | 'director_joined'; name: string | null }
  | { kind: 'other' };

/**
 * active      – counts towards the story
 * duplicate   – an exact copy of another record; hidden
 * superseded  – replaced by a later revision; kept as history
 * conflicting – shares an id with a different record; shown, but kept out of figures
 */
export type FilingStatus = 'active' | 'duplicate' | 'superseded' | 'conflicting';

export interface Filing {
  /** Unique within a run: the id, or "id#2", "id#3" for repeated ids. */
  key: string;
  id: string;
  form: string;
  kind: FilingKind;
  /** ISO date (YYYY-MM-DD). */
  filed: string;
  /** Date exactly as it appeared in the input. */
  filedAsGiven: string;
  dateFormat: 'iso' | 'dmy';
  dateAmbiguous: boolean;
  fy: string | null;
  fySource: 'reported' | 'derived' | 'none';
  note: string | null;
  status: FilingStatus;
  /** Key of the record this duplicates. */
  duplicateOf: string | null;
  /** Id of the record that replaced this one. */
  supersededBy: string | null;
  details: FilingDetails;
  /** Filled in at the end of the pipeline. */
  issueIds: string[];
  /** The original record, untouched. */
  raw: Readonly<Record<string, unknown>>;
}

export interface StepResult {
  filings: Filing[];
  issues: Issue[];
}

export interface RejectedRecord {
  /** Position in the input `filings` array (0-based). */
  index: number;
  id: string | null;
  reasons: string[];
}

// ── Coverage ────────────────────────────────────────────────────────────────

/**
 * found        – in our records
 * missing      – deadline passed, within the years our data covers, not found
 * awaited      – deadline passed, but later than anything in our data (data may be older)
 * not_yet_due  – deadline is after the as-of date
 */
export type CoverageStatus = 'found' | 'missing' | 'awaited' | 'not_yet_due';

export interface CoverageCell {
  status: CoverageStatus;
  recordId: string | null;
  /** Standard deadline (ISO), ignoring extensions. Used only to decide not_yet_due. */
  dueBy: string;
}

export interface CoverageRow {
  fy: string;
  accounts: CoverageCell;
  annualReturn: CoverageCell;
}

// ── Loans ───────────────────────────────────────────────────────────────────

export interface LoanSummary {
  registeredId: string | null;
  repaidIds: string[];
  lender: string | null;
  amountInr: number | null;
  registeredOn: string | null;
  repaidOn: string | null;
  status: 'no_repayment_recorded' | 'repaid' | 'unclear';
}

// ── Story output ────────────────────────────────────────────────────────────

export type FinancialView = 'corrected' | 'asFiled';

export type YearFinancials =
  | {
      status: 'missing';
      recordId: null;
      unitAsFiled: null;
      reported: null;
      corrected: null;
      revisions: [];
    }
  | {
      /** reported = as filed; revised = replaced an earlier filing; corrected = unit fix applied */
      status: 'reported' | 'revised' | 'corrected';
      recordId: string;
      unitAsFiled: Unit;
      reported: Money;
      corrected: Money | null;
      revisions: RevisionRecord[];
    };

export interface TimelineEvent {
  key: string;
  date: string;
  kind: FilingKind | 'board_change';
  recordIds: string[];
  title: string;
  detail: string | null;
  /** Most serious issue touching this event, or null. */
  severity: Severity | null;
  issueIds: string[];
  /** Records shown inside this event rather than at their own date (e.g. a disputed repayment). */
  related: { recordId: string; text: string; severity: Severity }[];
}

export interface YearStory {
  fy: string;
  /** "FY 2016-17" */
  label: string;
  /** "FY17" */
  shortLabel: string;
  isPartial: boolean;
  financials: YearFinancials;
  accounts: CoverageCell | null;
  annualReturn: CoverageCell | null;
  shareholders: number | null;
  events: TimelineEvent[];
  /** Headline using corrected figures. */
  headline: string;
  /** Headline using figures as filed; null when identical. */
  headlineAsFiled: string | null;
  issueIds: string[];
}

export interface ChartPoint {
  fy: string;
  label: string;
  shortLabel: string;
  status: YearFinancials['status'];
  isPartial: boolean;
  /** null = no data (draw a gap, never 0). Uses corrected figures. */
  revenueInr: number | null;
  profitInr: number | null;
  /** Figures as filed (same as above unless a correction applies). */
  revenueAsFiledInr: number | null;
  profitAsFiledInr: number | null;
}

export interface Kpis {
  latestFy: string | null;
  /** Whole years from incorporation to the as-of date. */
  yearsActive: number | null;
  latestRevenueInr: number | null;
  latestProfitInr: number | null;
  /** Profit / revenue × 100, one decimal. */
  marginPct: number | null;
  /** Revenue multiple over three financial years, when both ends have accounts. */
  growth: { fromFy: string; toFy: string; multiple: number } | null;
  profitableYears: number;
  reportedYears: number;
  /** Consecutive profitable reported years, counting back from the latest. */
  profitStreak: number;
  accountsFound: number;
  accountsExpected: number;
  annualReturnsNotFound: number;
  issuesToReview: number;
  currentDirectors: string[];
  latestShareholders: { fy: string; count: number } | null;
}

export interface DataQualityReport {
  /** Most serious first. */
  issues: Issue[];
  counts: Record<Severity, number>;
  /** conflict + error + adjusted + missing. */
  toReview: number;
  coverage: CoverageRow[];
  rejected: RejectedRecord[];
}

export interface CompanyStory {
  company: string;
  note: string | null;
  /** Null only when there are no dated filings and no asOf option. */
  asOf: string | null;
  incorporatedOn: string | null;
  /** Date of the most recent filing in the data (duplicates and superseded excluded). */
  latestFiledOn: string | null;
  /** All filings, sorted by date, including duplicates and superseded ones. */
  filings: Filing[];
  yearlyStory: YearStory[];
  chartSeries: ChartPoint[];
  summary: { sentence: string; kpis: Kpis };
  loans: LoanSummary[];
  dataQualityReport: DataQualityReport;
}

export type PipelineResult = { ok: true; story: CompanyStory } | { ok: false; error: InputError };
