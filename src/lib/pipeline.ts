import type { CompanyStory, DataQualityReport, Filing, Issue, PipelineResult, Severity, StepResult } from './types';
import { SEVERITY_ORDER } from './types';
import { compareFy, compareIso, daysBetween, fyEndDate, fyStartDate, parseFilingDate } from './dates';
import { inputError, safeParse } from './parse';
import { validateDocument } from './validate';
import { dedupeFilings } from './dedupe';
import { dateFormatIssues, deriveFinancialYears } from './fyMapping';
import { resolveRevisions } from './revisions';
import { detectUnitOutliers } from './units';
import { buildCoverage } from './coverage';
import { checkChronology } from './chronology';
import { makeIssue } from './copy';
import { buildChartSeries, buildKpis, buildSummarySentence, buildYearlyStory } from './story';

export interface PipelineOptions {
  /**
   * The date the page describes the company "as of" (YYYY-MM-DD), normally today.
   * Decides which filings are due yet. Defaults to the latest filing date in the
   * data, which keeps the pipeline pure (no hidden clock).
   */
  asOf?: string;
}

/** Steps that transform filings, in order. Each is pure: filings in, filings + issues out. */
export const FILING_STEPS: ReadonlyArray<(filings: Filing[]) => StepResult> = [
  dedupeFilings, // S1081 twice → once
  deriveFinancialYears, // null financial_year → April–March year of filing date
  dateFormatIssues, // non-ISO dates noted (after dedupe, so each is reported once)
  resolveRevisions, // S1171 replaces S1166, with exact deltas
  detectUnitOutliers, // S1239 "lakhs" → likely crores (runs on the official series)
];

const severityRank = (s: Severity) => SEVERITY_ORDER.indexOf(s);

/** On equal date and id, the record we use comes before its duplicate or replaced copy. */
const STATUS_RANK: Record<Filing['status'], number> = { active: 0, conflicting: 1, superseded: 2, duplicate: 3 };

export function sortIssues(issues: Issue[]): Issue[] {
  return [...issues].sort(
    (a, b) =>
      severityRank(a.severity) - severityRank(b.severity) ||
      (a.fy && b.fy ? compareFy(a.fy, b.fy) : a.fy ? -1 : b.fy ? 1 : 0) ||
      a.code.localeCompare(b.code),
  );
}

/** Guarantees unique issue ids even if two steps ever produce the same one. */
function uniqueIds(issues: Issue[]): Issue[] {
  const seen = new Map<string, number>();
  return issues.map((i) => {
    const n = (seen.get(i.id) ?? 0) + 1;
    seen.set(i.id, n);
    return n === 1 ? i : { ...i, id: `${i.id}~${n}` };
  });
}

/** "8½" from a number of days. */
function monthsText(days: number): string {
  const halves = Math.max(1, Math.round((days / 30.44) * 2));
  const whole = Math.floor(halves / 2);
  return halves % 2 ? `${whole === 0 ? '' : whole}½` : String(whole);
}

function buildReport(issues: Issue[], coverage: DataQualityReport['coverage'], rejected: DataQualityReport['rejected']): DataQualityReport {
  const counts = Object.fromEntries(SEVERITY_ORDER.map((s) => [s, 0])) as Record<Severity, number>;
  for (const i of issues) counts[i.severity]++;
  return {
    issues,
    counts,
    toReview: counts.conflict + counts.error + counts.adjusted + counts.missing,
    coverage,
    rejected,
  };
}

function run(input: unknown, options: PipelineOptions): PipelineResult {
  // 1. Parse (strings) – objects from a build-time import skip this.
  let data: unknown = input;
  if (typeof input === 'string' || input === undefined || input === null) {
    const parsed = safeParse(input ?? '');
    if (!parsed.ok) return parsed;
    data = parsed.data;
  }

  // 2. Validate shape and records.
  const validated = validateDocument(data);
  if (!validated.ok) return validated;
  const { company, note, rejected } = validated.doc;
  let filings = validated.doc.filings;
  const issues: Issue[] = [...validated.doc.issues];

  // 3. Filing transforms.
  for (const step of FILING_STEPS) {
    const r = step(filings);
    filings = r.filings;
    issues.push(...r.issues);
  }

  // 4. Company facts.
  const liveFilings = filings.filter((f) => f.status === 'active' || f.status === 'conflicting');
  const incorporation = liveFilings
    .filter((f) => f.kind === 'incorporation')
    .sort((a, b) => compareIso(a.filed, b.filed))[0];
  const incorporatedOn = incorporation?.filed ?? null;
  const firstFy =
    incorporation?.fy ??
    liveFilings.map((f) => f.fy).filter((fy): fy is string => fy !== null).sort(compareFy)[0] ??
    null;

  if (incorporation?.fy && incorporatedOn && incorporatedOn !== fyStartDate(incorporation.fy)) {
    issues.push(
      makeIssue('PARTIAL_FIRST_YEAR', { fy: incorporation.fy, recordIds: [incorporation.id] }, {
        fy: incorporation.fy,
        incorporatedOn,
        months: monthsText(daysBetween(incorporatedOn, fyEndDate(incorporation.fy)) + 1),
      }),
    );
  }

  const latestFiled = liveFilings.reduce<string | null>((m, f) => (!m || compareIso(f.filed, m) > 0 ? f.filed : m), null);
  const asOf = (options.asOf && parseFilingDate(options.asOf)?.iso) || latestFiled;

  // 5. Coverage and chronology checks.
  const { coverage, issues: coverageIssues } = asOf
    ? buildCoverage(filings, { firstFy, asOf })
    : { coverage: [], issues: [] };
  issues.push(...coverageIssues);

  const chronology = checkChronology(filings, incorporatedOn);
  issues.push(...chronology.issues);

  // 6. Finalise issues and attach their ids to filings.
  const finalIssues = sortIssues(uniqueIds(issues));
  const byRecord = new Map<string, string[]>();
  for (const i of finalIssues) for (const r of i.recordIds) byRecord.set(r, [...(byRecord.get(r) ?? []), i.id]);
  filings = filings
    .map((f) => ({ ...f, issueIds: byRecord.get(f.id) ?? [] }))
    .sort(
      (a, b) =>
        compareIso(a.filed, b.filed) ||
        a.id.localeCompare(b.id) ||
        STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
        a.key.localeCompare(b.key),
    );

  const report = buildReport(finalIssues, coverage, rejected);

  // 7. Story.
  const yearlyStory = buildYearlyStory({
    company,
    filings,
    issues: finalIssues,
    coverage,
    incorporatedOn,
    firstFy,
    disputedRepayments: chronology.disputedRepayments,
  });
  const kpis = buildKpis(yearlyStory, coverage, filings, report.toReview, { incorporatedOn, asOf });

  const story: CompanyStory = {
    company,
    note,
    asOf,
    incorporatedOn,
    latestFiledOn: latestFiled,
    filings,
    yearlyStory,
    chartSeries: buildChartSeries(yearlyStory),
    summary: { sentence: buildSummarySentence(company, yearlyStory, kpis, coverage), kpis },
    loans: chronology.loans,
    dataQualityReport: report,
  };
  return { ok: true, story };
}

/**
 * The single entry point: raw text (pasted / uploaded) or an already-parsed
 * object (build-time import) in, a CompanyStory or a friendly InputError out.
 * Never throws.
 */
export function runPipeline(input: unknown, options: PipelineOptions = {}): PipelineResult {
  try {
    return run(input, options);
  } catch (e) {
    return {
      ok: false,
      error: inputError('INTERNAL_ERROR', 'Something went wrong', 'We hit an unexpected problem reading this data. Nothing has been changed.', {
        detail: e instanceof Error ? e.message : String(e),
        hint: 'Try the sample data, or check the file for unusual values.',
      }),
    };
  }
}
