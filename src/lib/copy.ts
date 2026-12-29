/**
 * Every sentence a user reads comes from this file, so wording can be reviewed
 * (and later translated) in one place. Functions here only format text; they
 * make no decisions about the data.
 *
 * House rule: say "not found in our records", never "not filed".
 */
import type { Filing, FilingKind, Issue, IssueCode, Money, Severity, Unit } from './types';
import { formatDate, formatMonthYear, fyEndDate, fyLabel } from './dates';
import { formatINR, formatMultiple, groupIndian, pctChange } from './money';

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Shortens user-supplied text used inside sentences. The full value stays in the data. */
export function clip(text: string, max = 80): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const cut = chars.slice(0, max - 1).join('');
  // Prefer ending at a word boundary, unless that would lose more than a quarter of the text.
  const space = cut.lastIndexOf(' ');
  const end = space > cut.length * 0.75 ? cut.slice(0, space) : cut;
  return `${end.replace(/[\s,;:–-]+$/u, '')}…`;
}

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

/** "A, B and C" */
export function listJoin(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** How a figure was written in the filing: "₹8.91 lakh", "₹18,40,000". */
export function asFiledText(value: number, unit: Unit): string {
  const sign = value < 0 ? '\u2212' : '';
  const abs = Math.abs(value);
  if (unit === 'rupees') return `${sign}₹${groupIndian(abs)}`;
  return `${sign}₹${abs} ${unit === 'lakhs' ? 'lakh' : 'crore'}`;
}

const unitName = (u: Unit) => (u === 'lakhs' ? 'lakh' : u === 'crores' ? 'crore' : 'rupees');

interface Text {
  title: string;
  explanation: string;
  action: string;
}

interface Spec<P> {
  severity: Severity;
  text: (p: P) => Text;
}
const spec = <P>(severity: Severity, text: (p: P) => Text): Spec<P> => ({ severity, text });

// ── Issue copy ──────────────────────────────────────────────────────────────

const SPECS = {
  MISSING_COMPANY_NAME: spec<Record<string, never>>('info', () => ({
    title: 'Company name missing',
    explanation: "The data didn't include a company name.",
    action: 'Shown as "Unnamed company".',
  })),

  NO_FILINGS: spec<Record<string, never>>('info', () => ({
    title: 'No filings yet',
    explanation: "This data doesn't contain any filings, so there's nothing to chart or check.",
    action: 'Nothing to show yet.',
  })),

  RECORD_REJECTED: spec<{ index: number; id: string | null; reasons: string[] }>('error', (p) => ({
    title: "A record couldn't be read",
    explanation: `${p.id ? `Filing ${clip(p.id, 40)}` : `Record number ${p.index + 1}`} was skipped because ${listJoin(p.reasons)}.`,
    action: 'Left out of the page. Every other record is still shown.',
  })),

  UNKNOWN_FORM: spec<{ form: string }>('info', (p) => ({
    title: 'Unfamiliar filing type',
    explanation: `We don't recognise the filing type "${clip(p.form, 60)}". It appears in the timeline under its own name.`,
    action: 'Shown as filed, without further checks.',
  })),

  DATE_FORMAT_NORMALIZED: spec<{ asGiven: string; iso: string }>('info', (p) => ({
    title: 'Date written in a different format',
    explanation: `This filing's date was written as ${clip(p.asGiven, 30)}. We read it as ${formatDate(p.iso)} (day/month/year).`,
    action: 'Converted to the standard date format.',
  })),

  DATE_AMBIGUOUS: spec<{ asGiven: string; iso: string }>('adjusted', (p) => {
    const [y, m, d] = p.iso.split('-');
    const swapped = `${y}-${d}-${m}`;
    return {
      title: 'Date could be read two ways',
      explanation: `${clip(p.asGiven, 30)} could mean ${formatDate(p.iso)} or ${formatDate(swapped)}. We've read it as day/month/year, the usual Indian format.`,
      action: `Shown as ${formatDate(p.iso)}. Check the original filing if the exact date matters.`,
    };
  }),

  DUPLICATE_MERGED: spec<{ id: string; copies: number; datesAsGiven: string[] }>('info', (p) => {
    const formats = [...new Set(p.datesAsGiven)];
    const dateNote =
      formats.length > 1 ? ` Only the date was written differently (${listJoin(formats.map((f) => clip(f, 30)))}).` : '';
    return {
      title: 'Filing listed twice',
      explanation: `Filing ${clip(p.id, 40)} appeared ${p.copies === 2 ? 'twice' : `${p.copies} times`} in the records we received, with the same details.${dateNote}`,
      action: "We've shown it once.",
    };
  }),

  DUPLICATE_CONFLICT: spec<{ id: string; copies: number }>('conflict', (p) => ({
    title: 'Different filings share one ID',
    explanation: `${p.copies} records use the ID ${clip(p.id, 40)} but contain different details, so we can't tell which is correct.`,
    action: 'All copies are shown and marked as conflicting. None is used in charts or totals.',
  })),

  REVISION_SUPERSEDED: spec<{
    kind: FilingKind;
    fy: string;
    officialId: string;
    officialFiled: string;
    original: { id: string; filed: string; reported: Money | null };
    official: Money | null;
    delta: Money | null;
    supersededIds: string[];
  }>('info', (p) => {
    const what = p.kind === 'accounts' ? 'accounts' : 'annual return';
    let change = '';
    if (p.original.reported && p.official && p.delta) {
      const o = p.original.reported;
      const n = p.official;
      change =
        ` Revenue changed from ${formatINR(o.revenueInr)} to ${formatINR(n.revenueInr)} (${formatINR(p.delta.revenueInr, { signed: true })})` +
        ` and profit from ${formatINR(o.profitInr)} to ${formatINR(n.profitInr)} (${formatINR(p.delta.profitInr, { signed: true })}).`;
    }
    return {
      title: `${fyLabel(p.fy)} ${what} were revised`.replace('return were', 'return was'),
      explanation: `The company revised its ${fyLabel(p.fy)} ${what} on ${formatDate(p.officialFiled)}.${change}`,
      action: 'We show the revised version. The original stays in the filing history.',
    };
  }),

  UNIT_SUSPECTED: spec<{
    fy: string;
    unitAsFiled: Unit;
    suggestedUnit: Unit;
    revenueAsFiled: number;
    profitAsFiled: number;
    reported: Money;
    corrected: Money;
    prevFy: string;
    nextFy: string;
    prevRevenueInr: number;
    nextRevenueInr: number;
    direction: 'low' | 'high';
  }>('adjusted', (p) => {
    const r = Math.abs(p.reported.revenueInr);
    const swing =
      p.direction === 'low'
        ? `a ${Math.abs(pctChange(p.prevRevenueInr, r) ?? 0)}% drop from ${fyLabel(p.prevFy)} followed by a ${Math.round(p.nextRevenueInr / r)}-fold jump in ${fyLabel(p.nextFy)}`
        : `a ${Math.round(r / p.prevRevenueInr)}-fold jump from ${fyLabel(p.prevFy)} followed by a ${Math.abs(pctChange(r, p.nextRevenueInr) ?? 0)}% drop in ${fyLabel(p.nextFy)}`;
    return {
      title: `${fyLabel(p.fy)} figures look like they're in the wrong unit`,
      explanation:
        `The ${fyLabel(p.fy)} filing gives revenue as ${asFiledText(p.revenueAsFiled, p.unitAsFiled)}. ` +
        `That would mean ${swing}. ` +
        `It almost certainly means revenue of ${formatINR(p.corrected.revenueInr)} and profit of ${formatINR(p.corrected.profitInr)}.`,
      action: `We show the corrected figures (in ${unitName(p.suggestedUnit)}), marked in amber. Turn on "Show as filed" to see the original.`,
    };
  }),

  FIGURE_OUTLIER: spec<{ fy: string; revenueInr: number; prevFy: string; nextFy: string }>('conflict', (p) => ({
    title: `Unusual figure in ${fyLabel(p.fy)}`,
    explanation: `Revenue of ${formatINR(p.revenueInr)} is far out of line with ${fyLabel(p.prevFy)} and ${fyLabel(p.nextFy)}, and a unit mix-up doesn't explain it.`,
    action: 'Shown as filed and flagged. Check the original filing.',
  })),

  FY_DERIVED: spec<{ annual: boolean; count: number }>('info', (p) =>
    p.annual
      ? {
          title: 'Financial year assumed',
          explanation: `${p.count} annual ${plural(p.count, 'filing')} didn't say which year ${p.count === 1 ? 'it covers' : 'they cover'}. Accounts and returns are filed after a year ends, so we've assumed the year before the filing date.`,
          action: 'Placed in the assumed year and marked as worked out by us.',
        }
      : {
          title: 'Year worked out from the filing date',
          explanation: `${p.count} one-off ${plural(p.count, 'filing')} (such as incorporation, share issues, loans and director changes) ${p.count === 1 ? "isn't" : "aren't"} tied to a financial year. We've placed ${p.count === 1 ? 'it' : 'them'} in the April–March year of the filing date.`,
          action: 'Grouped by filing date. This is expected, not an error.',
        },
  ),

  PARTIAL_FIRST_YEAR: spec<{ fy: string; incorporatedOn: string; months: string }>('info', (p) => ({
    title: `${fyLabel(p.fy)} was a part year`,
    explanation: `The company was incorporated on ${formatDate(p.incorporatedOn)}, so its first financial year ran for about ${p.months} months. Growth from this year isn't a like-for-like comparison.`,
    action: 'Marked as a part year.',
  })),

  MISSING_ACCOUNTS: spec<{ fy: string; activity: string | null; comparedWith: string | null }>('missing', (p) => ({
    title: `No accounts found for ${fyLabel(p.fy)}`,
    explanation:
      `We don't have financial statements for ${fyLabel(p.fy)}.` +
      (p.activity
        ? ` The company was still active that year (${p.activity}), so this is a gap in the records, not a pause in the business.`
        : ' This is a gap in the records we hold. It doesn\'t by itself mean they weren\'t filed.'),
    action:
      'Left as a gap in the chart, never shown as zero.' +
      (p.comparedWith ? ` The next year is compared with ${fyLabel(p.comparedWith)} instead.` : ''),
  })),

  MISSING_ANNUAL_RETURNS: spec<{ fys: string[] }>('missing', (p) => ({
    title: `${p.fys.length} annual ${plural(p.fys.length, 'return')} not found`,
    explanation:
      `Each year a company files its accounts and an annual return. We couldn't find annual returns for ${listJoin(p.fys.map(fyLabel))}. ` +
      'They may have been filed but not yet reached our data. Check the MCA portal before relying on this.',
    action: 'Marked "not found" in the filing checklist.',
  })),

  FILINGS_AWAITED: spec<{ fy: string; due: { what: string; dueBy: string }[]; latestFiled: string }>('missing', (p) => ({
    title: `${fyLabel(p.fy)} filings not in our data yet`,
    explanation: (() => {
      const [first, second] = p.due;
      const verb = (what: string) => (what === 'accounts' ? 'were' : 'was');
      const dueText = second
        ? `The ${fyLabel(p.fy)} ${first!.what} ${verb(first!.what)} due by ${formatDate(first!.dueBy)} and the ${second.what} by ${formatDate(second.dueBy)}.`
        : `The ${fyLabel(p.fy)} ${first!.what} ${verb(first!.what)} due by ${formatDate(first!.dueBy)}.`;
      return `${dueText} Our latest record is from ${formatDate(p.latestFiled)}, so ${second || first!.what === 'accounts' ? 'they' : 'it'} may not have reached us yet.`;
    })(),
    action: 'Shown as "due, not yet seen".',
  })),

  LOAN_REPAID_BEFORE_REGISTERED: spec<{
    lender: string | null;
    amountInr: number | null;
    registeredOn: string;
    repaidOn: string;
  }>('conflict', (p) => ({
    title: 'Loan repaid before it was registered',
    explanation:
      `Our records show this ${p.amountInr !== null ? `${formatINR(p.amountInr)} ` : ''}loan${p.lender ? ` from ${clip(p.lender, 60)}` : ''} ` +
      `repaid on ${formatDate(p.repaidOn)}, before it was registered on ${formatDate(p.registeredOn)}. ` +
      "That can't be right, so one of the dates is probably wrong. Check the loan (charge) records on the MCA portal before relying on either date.",
    action: 'Loan status shown as "unclear". The repayment is shown under the loan, not at its own date.',
  })),

  REPAYMENT_WITHOUT_LOAN: spec<{ lender: string | null; amountInr: number | null; repaidOn: string }>('info', (p) => ({
    title: 'Repayment with no matching loan',
    explanation: `We found a repayment${p.amountInr !== null ? ` of ${formatINR(p.amountInr)}` : ''}${p.lender ? ` to ${clip(p.lender, 60)}` : ''} on ${formatDate(p.repaidOn)}, but no matching loan registration. The loan may be older than our records.`,
    action: 'Shown at its filing date.',
  })),

  FILED_BEFORE_YEAR_END: spec<{ form: string; fy: string; filed: string }>('conflict', (p) => ({
    title: `${clip(p.form, 40)} dated before its year ended`,
    explanation: `This ${clip(p.form, 40).toLowerCase()} for ${fyLabel(p.fy)} is dated ${formatDate(p.filed)}, but that year only ended on ${formatDate(fyEndDate(p.fy))}. The date or the year is probably wrong.`,
    action: 'Shown as filed and flagged.',
  })),

  EVENT_BEFORE_INCORPORATION: spec<{ form: string; filed: string; incorporatedOn: string }>('conflict', (p) => ({
    title: 'Filing dated before the company existed',
    explanation: `This ${clip(p.form, 40).toLowerCase()} is dated ${formatDate(p.filed)}, before the company was incorporated on ${formatDate(p.incorporatedOn)}. The date is probably wrong.`,
    action: 'Shown as filed and flagged.',
  })),
} satisfies { [C in IssueCode]: Spec<never> };

export type IssueParams<C extends IssueCode> = Parameters<(typeof SPECS)[C]['text']>[0];

/** "Why it matters", written for a business owner rather than an analyst. */
const IMPACT: { [C in IssueCode]: string | ((p: IssueParams<C>) => string) } = {
  MISSING_COMPANY_NAME: "Without a name it's harder to be sure these filings belong to the company you're checking.",
  NO_FILINGS: "With no filings there's no history to describe yet.",
  RECORD_REJECTED: 'A skipped record could hold an event or figures that would change the story.',
  UNKNOWN_FORM: "We can't check filings we don't recognise, so this one isn't part of the analysis.",
  DATE_FORMAT_NORMALIZED: 'Mixed date formats can put events in the wrong order, or even the wrong year.',
  DATE_AMBIGUOUS: 'If the day and month are swapped, the event could land in the wrong month or financial year.',
  DUPLICATE_MERGED: "Counting the same filing twice would double that year's figures.",
  DUPLICATE_CONFLICT: "When two records claim to be the same filing, either set of figures could be wrong.",
  REVISION_SUPERSEDED: 'Revised accounts replace the originals, so relying on the first version would mean using outdated figures.',
  UNIT_SUSPECTED:
    'Taken at face value, one wrong label makes a growing business look as if it nearly collapsed for a year. Anyone judging its track record would be misled.',
  FIGURE_OUTLIER: 'A figure this far out of line can distort growth rates and averages.',
  FY_DERIVED: (p) =>
    p.annual
      ? 'If our assumption is wrong, these figures would sit under the wrong year.'
      : 'It only affects which year an event is grouped under on this page.',
  PARTIAL_FIRST_YEAR: 'Comparing a short first year with a full one makes growth look bigger than it was.',
  MISSING_ACCOUNTS:
    "Without that year's accounts we can't see revenue or profit for it, and growth across the gap is less certain. Lenders and investors usually ask about gaps like this.",
  MISSING_ANNUAL_RETURNS:
    'Annual returns record who owns and runs the company. Gaps make it harder to confirm ownership changes in those years.',
  FILINGS_AWAITED: 'The most recent year may be missing from this page, so the latest picture may be incomplete.',
  LOAN_REPAID_BEFORE_REGISTERED:
    'Whether a loan is still outstanding affects how much the company owes. Lenders and buyers check these loan records, so the dates need to be right.',
  REPAYMENT_WITHOUT_LOAN: "Without the original loan record we can't see when it was taken or for how much.",
  FILED_BEFORE_YEAR_END: 'A wrong date or year can put figures in the wrong place in the story.',
  EVENT_BEFORE_INCORPORATION: "A filing can't come before the company existed, so this date can't be relied on.",
};

export interface IssueBase {
  recordIds?: string[];
  fy?: string | null;
  /** Extra text to keep ids unique when recordIds and fy are not enough. */
  idSuffix?: string;
  severity?: Severity;
}

/** Builds an Issue with its copy. The only way issues are created. */
export function makeIssue<C extends IssueCode>(code: C, base: IssueBase, params: IssueParams<C>): Issue {
  const s = SPECS[code] as Spec<IssueParams<C>>;
  const recordIds = base.recordIds ?? [];
  const fy = base.fy ?? null;
  const idParts = [code, recordIds.join('+'), fy ?? '', base.idSuffix ?? ''].filter(Boolean);
  return {
    id: idParts.join(':'),
    code,
    severity: base.severity ?? s.severity,
    fy,
    recordIds,
    ...s.text(params),
    impact: typeof IMPACT[code] === 'function' ? (IMPACT[code] as (p: IssueParams<C>) => string)(params) : (IMPACT[code] as string),
    data: { ...(params as Record<string, unknown>) },
  };
}

// ── Timeline event copy ─────────────────────────────────────────────────────

export function eventText(f: Filing): { title: string; detail: string | null } {
  const d = f.details;
  switch (d.kind) {
    case 'incorporation': {
      const parts: string[] = [];
      if (d.directors.length) parts.push(`First directors: ${listJoin(d.directors.map((n) => clip(n, 60)))}`);
      if (d.capitalInr !== null) parts.push(`Capital recorded: ${formatINR(d.capitalInr)}`);
      return { title: 'Company incorporated', detail: parts.join(' · ') || null };
    }
    case 'share_allotment': {
      const parts: string[] = [];
      if (d.shares !== null) parts.push(`${groupIndian(d.shares)} ${plural(d.shares, 'share')}`);
      if (d.raisedInr !== null) parts.push(`${d.shares !== null ? 'for ' : 'raising '}${formatINR(d.raisedInr)}`);
      let detail = parts.join(' ');
      if (d.shares && d.raisedInr !== null) detail += ` (${formatINR(Math.round(d.raisedInr / d.shares))} a share)`;
      return { title: 'New shares issued', detail: detail || null };
    }
    case 'loan_registered':
      return {
        title: `Loan registered${d.lender ? ` with ${clip(d.lender, 60)}` : ''}`,
        detail: d.amountInr !== null ? formatINR(d.amountInr) : null,
      };
    case 'loan_repaid':
      return {
        title: `Loan repaid${d.lender ? ` to ${clip(d.lender, 60)}` : ''}`,
        detail: d.amountInr !== null ? formatINR(d.amountInr) : null,
      };
    case 'director_joined':
      return { title: `${d.name ? clip(d.name, 60) : 'A new director'} joined as director`, detail: null };
    case 'director_left':
      return { title: `${d.name ? clip(d.name, 60) : 'A director'} stepped down as director`, detail: null };
    case 'accounts':
      return { title: 'Accounts filed', detail: null };
    case 'annual_return':
      return { title: 'Annual return filed', detail: null };
    case 'other':
      return { title: clip(f.form, 80), detail: null };
  }
}

export function boardChangeTitle(joined: string[], left: string[]): string {
  const j = joined.map((n) => clip(n, 60));
  const l = left.map((n) => clip(n, 60));
  if (j.length === 1 && l.length === 1) return `Board change: ${j[0]} replaced ${l[0]}`;
  const parts: string[] = [];
  if (j.length) parts.push(`${listJoin(j)} joined`);
  if (l.length) parts.push(`${listJoin(l)} left`);
  return `Board change: ${parts.join('; ')}`;
}

export function disputedRepaymentText(repaidOn: string): string {
  return `Repayment recorded on ${formatDate(repaidOn)}, before this loan was registered. Status unclear.`;
}

/** Short description of what a company did in a year, used as evidence it was active. */
export function activityPhrase(f: Filing): string {
  const when = formatMonthYear(f.filed);
  switch (f.kind) {
    case 'director_joined':
    case 'director_left':
      return `it changed directors in ${when}`;
    case 'share_allotment':
      return `it issued shares in ${when}`;
    case 'loan_registered':
      return `it registered a loan in ${when}`;
    case 'loan_repaid':
      return `it recorded a loan repayment in ${when}`;
    case 'annual_return':
      return `it filed an annual return in ${when}`;
    default:
      return `it made a filing in ${when}`;
  }
}

// ── Headlines & summary ─────────────────────────────────────────────────────

function profitPhrase(profitInr: number): string {
  if (profitInr > 0) return `profit ${formatINR(profitInr)}`;
  if (profitInr < 0) return `loss ${formatINR(Math.abs(profitInr))}`;
  return 'broke even';
}

export function yearHeadline(p: {
  money: Money | null;
  prev: { fy: string; money: Money; yearsBack: number } | null;
  isPartial: boolean;
}): string {
  if (!p.money) return 'No accounts found for this year.';
  const { revenueInr, profitInr } = p.money;

  if (!p.prev) {
    const lead = p.isPartial ? 'First (part) year' : 'First year on record';
    return `${lead}: revenue ${formatINR(revenueInr)}, ${profitPhrase(profitInr)}.`;
  }

  const before = p.prev.money.revenueInr;
  let revenue: string;
  if (before > 0 && revenueInr >= 0) {
    const ratio = revenueInr / before;
    if (ratio >= 2) revenue = `Revenue grew ${formatMultiple(ratio)} to ${formatINR(revenueInr)}`;
    else {
      const pct = pctChange(before, revenueInr) ?? 0;
      revenue =
        pct === 0
          ? `Revenue flat at ${formatINR(revenueInr)}`
          : `Revenue ${pct > 0 ? 'up' : 'down'} ${Math.abs(pct)}% to ${formatINR(revenueInr)}`;
    }
    if (p.prev.yearsBack > 1) revenue += ` since ${fyLabel(p.prev.fy)}`;
  } else {
    revenue = `Revenue ${formatINR(revenueInr)}`;
  }
  return `${revenue}; ${profitPhrase(profitInr)}.`;
}

export function summarySentence(p: {
  company: string;
  first: { fy: string; revenueInr: number; isPartial: boolean } | null;
  latest: { fy: string; revenueInr: number } | null;
  profitableYears: number;
  reportedYears: number;
  profitStreak: number;
  missingFys: string[];
}): string {
  const name = clip(p.company, 80);
  if (!p.first || !p.latest) return `We couldn't find any financial statements for ${name} yet.`;

  let s: string;
  if (p.first.fy === p.latest.fy) {
    s = `${name} reported revenue of ${formatINR(p.latest.revenueInr)} in ${fyLabel(p.latest.fy)}.`;
  } else {
    const verb = p.latest.revenueInr > p.first.revenueInr ? 'grew' : 'went';
    const firstNote = p.first.isPartial ? ', its first (part) year,' : '';
    s =
      `${name} ${verb} from ${formatINR(p.first.revenueInr)} revenue in ${fyLabel(p.first.fy)}${firstNote} ` +
      `to ${formatINR(p.latest.revenueInr)} in ${fyLabel(p.latest.fy)}.`;
  }

  const n = p.reportedYears;
  if (p.profitableYears === n && n > 1) s += ` It made a profit in all ${n} reported years.`;
  else if (p.profitableYears === 0) s += ` It didn't report a profit in any of its ${n} reported ${plural(n, 'year')}.`;
  else {
    s += ` It made a profit in ${p.profitableYears} of ${n} reported ${plural(n, 'year')}`;
    s += p.profitStreak >= 2 ? `, including each of the last ${p.profitStreak}.` : '.';
  }

  if (p.missingFys.length) {
    s += ` No accounts were found for ${listJoin(p.missingFys.map(fyLabel))}.`;
  }
  return s;
}

/**
 * One line describing a filing exactly as filed (no corrections), for the raw
 * filings table and the timeline's expanded view.
 */
export function filingSummary(f: Filing): string {
  const d = f.details;
  if (d.kind === 'accounts') {
    const profitWord = d.profitAsFiled < 0 ? 'loss' : 'profit';
    return `Revenue ${asFiledText(d.revenueAsFiled, d.unit)} · ${profitWord} ${asFiledText(Math.abs(d.profitAsFiled), d.unit)}`;
  }
  if (d.kind === 'annual_return') {
    return d.shareholders !== null ? `${d.shareholders} ${plural(d.shareholders, 'shareholder')}` : 'Shareholder count not given';
  }
  const { title, detail } = eventText(f);
  return [title, detail].filter(Boolean).join(' · ');
}
