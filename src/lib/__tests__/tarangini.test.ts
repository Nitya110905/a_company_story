/**
 * End-to-end checks of the pipeline against the sample filings.json.
 * One block per finding from the data audit.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import sample from '../../data/filings.json';
import { runPipeline } from '../pipeline';
import { formatINR } from '../money';
import type { CompanyStory, Issue } from '../types';

const TODAY = '2026-12-29';

function story(input: unknown = sample, asOf: string | null = TODAY): CompanyStory {
  const r = runPipeline(input, asOf ? { asOf } : {});
  if (!r.ok) throw new Error(`pipeline failed: ${r.error.message}`);
  return r.story;
}

const s = story();
const issuesBy = (code: Issue['code']) => s.dataQualityReport.issues.filter((i) => i.code === code);
const year = (fy: string) => s.yearlyStory.find((y) => y.fy === fy)!;
const byKey = (key: string) => s.filings.find((f) => f.key === key)!;

describe('sample data: overall', () => {
  it('reads every record without rejecting any', () => {
    expect(s.company).toBe('Tarangini Packaging Private Limited');
    expect(s.filings).toHaveLength(19);
    expect(s.dataQualityReport.rejected).toEqual([]);
    expect(s.latestFiledOn).toBe('2025-10-30');
  });

  it('gives the same result for raw text and a parsed object', () => {
    const text = readFileSync(new URL('../../data/filings.json', import.meta.url), 'utf8');
    expect(story(text)).toEqual(s);
  });

  it('does not mutate its input', () => {
    const copy = structuredClone(sample);
    story(copy);
    expect(copy).toEqual(sample);
  });

  it('sorts filings by date', () => {
    const dates = s.filings.map((f) => f.filed);
    expect(dates).toEqual([...dates].sort());
  });

  it('has unique issue ids, every one attached to its records', () => {
    const ids = s.dataQualityReport.issues.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const i of s.dataQualityReport.issues) {
      for (const r of i.recordIds) expect(s.filings.find((f) => f.id === r)?.issueIds).toContain(i.id);
    }
  });

  it('counts 5 items to review: loan conflict, unit fix, missing accounts, missing returns, awaited FY 2025-26', () => {
    const { counts, toReview } = s.dataQualityReport;
    expect(counts).toEqual({ conflict: 1, error: 0, adjusted: 1, missing: 3, info: 4 });
    expect(toReview).toBe(5);
    expect(s.dataQualityReport.issues[0]!.code).toBe('LOAN_REPAID_BEFORE_REGISTERED'); // most serious first
  });

  it('never calls anything "late" or "not filed", and makes no capital claims', () => {
    const text = s.dataQualityReport.issues.map((i) => `${i.title} ${i.explanation} ${i.action}`).join(' ');
    expect(text).not.toMatch(/\blate\b/i);
    expect(text).not.toMatch(/\bnot filed\b/i);
    expect(text).not.toMatch(/capital/i);
  });
});

describe('1. dates normalised to ISO', () => {
  it('every filing date is YYYY-MM-DD', () => {
    for (const f of s.filings) expect(f.filed).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('reads S1081 "29/10/2019" as 2019-10-29 and keeps the original text', () => {
    const dmy = s.filings.find((f) => f.id === 'S1081' && f.dateFormat === 'dmy')!;
    expect(dmy.filed).toBe('2019-10-29');
    expect(dmy.filedAsGiven).toBe('29/10/2019');
    expect(dmy.dateAmbiguous).toBe(false); // 29 can't be a month
  });
});

describe('2. duplicate S1081', () => {
  it('keeps the ISO copy and marks the other as a duplicate', () => {
    const copies = s.filings.filter((f) => f.id === 'S1081');
    expect(copies).toHaveLength(2);
    const active = copies.filter((f) => f.status === 'active');
    expect(active).toHaveLength(1);
    expect(active[0]!.filedAsGiven).toBe('2019-10-29');
    const dup = copies.find((f) => f.status === 'duplicate')!;
    expect(dup.duplicateOf).toBe(active[0]!.key);
  });

  it('logs one plain-English note, and no separate date-format note', () => {
    const [issue, ...rest] = issuesBy('DUPLICATE_MERGED');
    expect(rest).toEqual([]);
    expect(issue!.severity).toBe('info');
    expect(issue!.explanation).toContain('appeared twice');
    expect(issue!.explanation).toContain('29/10/2019 and 2019-10-29');
    expect(issue!.action).toBe("We've shown it once.");
    expect(issuesBy('DATE_FORMAT_NORMALIZED')).toEqual([]);
  });

  it('counts FY 2018-19 once in the figures', () => {
    expect(s.chartSeries.filter((p) => p.fy === '2018-19')).toHaveLength(1);
    expect(year('2018-19').financials.recordId).toBe('S1081');
  });
});

describe('3. units → whole rupees', () => {
  it.each([
    ['S1014', 1_840_000, -310_000], // rupees
    ['S1042', 9_640_000, 410_000], // lakhs
    ['S1129', 19_830_000, -2_260_000], // lakhs, negative
    ['S1204', 63_800_000, 5_400_000], // crores
    ['S1266', 112_460_000, 10_230_000], // lakhs
  ])('%s reported as ₹%i revenue / ₹%i profit', (id, revenue, profit) => {
    const f = byKey(id);
    expect(f.details.kind === 'accounts' && f.details.reported).toEqual({ revenueInr: revenue, profitInr: profit });
  });

  it('formats in lakhs and crores', () => {
    expect(formatINR(1_840_000)).toBe('₹18.4 L');
    expect(formatINR(-310_000)).toBe('\u2212₹3.1 L');
    expect(formatINR(112_460_000)).toBe('₹11.25 Cr');
  });
});

describe('4. revision: S1171 replaces S1166 (FY 2021-22)', () => {
  it('marks S1166 superseded by S1171', () => {
    expect(byKey('S1166').status).toBe('superseded');
    expect(byKey('S1166').supersededBy).toBe('S1171');
    expect(byKey('S1171').status).toBe('active');
  });

  it('attaches S1166 to S1171 with the exact delta (+₹10 L revenue, −₹1.7 L profit)', () => {
    const d = byKey('S1171').details;
    expect(d.kind).toBe('accounts');
    if (d.kind !== 'accounts') return;
    expect(d.revisions).toEqual([
      {
        id: 'S1166',
        filed: '2022-10-27',
        reported: { revenueInr: 40_290_000, profitInr: 3_150_000 },
        delta: { revenueInr: 1_000_000, profitInr: -170_000 },
      },
    ]);
  });

  it('uses the revised figures for the year and explains the change', () => {
    const fin = year('2021-22').financials;
    expect(fin.status).toBe('revised');
    expect(fin.reported).toEqual({ revenueInr: 41_290_000, profitInr: 2_980_000 });
    const [issue] = issuesBy('REVISION_SUPERSEDED');
    expect(issue!.recordIds).toEqual(['S1171', 'S1166']);
    expect(issue!.explanation).toBe(
      'The company revised its FY 2021-22 accounts on 15 Dec 2022. Revenue changed from ₹4.03 Cr to ₹4.13 Cr (+₹10 L) and profit from ₹31.5 L to ₹29.8 L (\u2212₹1.7 L).',
    );
  });
});

describe('5. suspected unit mislabel: S1239 (FY 2023-24)', () => {
  const f = byKey('S1239');
  const d = f.details.kind === 'accounts' ? f.details : null;

  it('keeps the reported figures untouched (₹8.91 L / ₹77,000)', () => {
    expect(d!.unit).toBe('lakhs');
    expect(d!.revenueAsFiled).toBe(8.91);
    expect(d!.reported).toEqual({ revenueInr: 891_000, profitInr: 77_000 });
  });

  it('attaches a crores correction (₹8.91 Cr / ₹77 L)', () => {
    expect(d!.correction).toEqual({ unit: 'crores', money: { revenueInr: 89_100_000, profitInr: 7_700_000 } });
    expect(formatINR(89_100_000)).toBe('₹8.91 Cr');
    expect(formatINR(7_700_000)).toBe('₹77 L');
  });

  it('exposes both values for the toggle, corrected by default', () => {
    const point = s.chartSeries.find((p) => p.fy === '2023-24')!;
    expect(point.status).toBe('corrected');
    expect(point.revenueInr).toBe(89_100_000);
    expect(point.revenueAsFiledInr).toBe(891_000);
    expect(point.profitInr).toBe(7_700_000);
    expect(point.profitAsFiledInr).toBe(77_000);
    expect(year('2023-24').headline).toBe('Revenue up 40% to ₹8.91 Cr; profit ₹77 L.');
    expect(year('2023-24').headlineAsFiled).toBe('Revenue down 99% to ₹8.91 L; profit ₹77,000.');
  });

  it('raises one amber "adjusted" issue with the reasoning', () => {
    const issues = issuesBy('UNIT_SUSPECTED');
    expect(issues).toHaveLength(1);
    expect(issues[0]!.severity).toBe('adjusted');
    expect(issues[0]!.recordIds).toEqual(['S1239']);
    expect(issues[0]!.explanation).toContain('99% drop from FY 2022-23 followed by a 126-fold jump in FY 2024-25');
    expect(issuesBy('FIGURE_OUTLIER')).toEqual([]);
  });

  it('does not flag any other year', () => {
    const corrected = s.filings.filter((x) => x.details.kind === 'accounts' && x.details.correction);
    expect(corrected.map((x) => x.id)).toEqual(['S1239']);
  });
});

describe('6. missing FY 2020-21 accounts', () => {
  it('appears in the story as an explicit gap, never as zero', () => {
    const y = year('2020-21');
    expect(y.financials.status).toBe('missing');
    expect(y.financials.reported).toBeNull();
    const point = s.chartSeries.find((p) => p.fy === '2020-21')!;
    expect(point.revenueInr).toBeNull();
    expect(point.profitInr).toBeNull();
    expect(y.headline).toBe('No accounts found for this year.');
  });

  it('is the only missing accounts year, with evidence the company was active', () => {
    const issues = issuesBy('MISSING_ACCOUNTS');
    expect(issues.map((i) => i.fy)).toEqual(['2020-21']);
    expect(issues[0]!.explanation).toContain('it changed directors in December 2020');
    expect(issues[0]!.action).toContain('compared with FY 2019-20');
  });

  it('never uses the gap year as a growth base (KPI growth is dropped, not divided by zero)', () => {
    expect(s.summary.kpis.growth).toEqual({ fromFy: '2021-22', toFy: '2024-25', multiple: 112_460_000 / 41_290_000 });
    // Without FY 2024-25 the 3-year window would start at FY 2020-21, which has no accounts.
    const withoutLatest = { ...sample, filings: sample.filings.filter((f) => f.id !== 'S1266') };
    const k = story(withoutLatest).summary.kpis;
    expect(k.latestFy).toBe('2023-24');
    expect(k.growth).toBeNull();
    expect(k.reportedYears).toBe(7);
    expect(k.accountsExpected - k.accountsFound).toBe(1);
  });

  it('compares FY 2021-22 with FY 2019-20 and names the base year', () => {
    expect(year('2021-22').headline).toBe('Revenue grew 2.1× to ₹4.13 Cr since FY 2019-20; profit ₹29.8 L.');
  });

  it('lists the 6 annual returns not found, and FY 2025-26 as awaited', () => {
    const [returns] = issuesBy('MISSING_ANNUAL_RETURNS');
    expect(returns!.data.fys).toEqual(['2018-19', '2019-20', '2020-21', '2021-22', '2023-24', '2024-25']);
    const [awaited] = issuesBy('FILINGS_AWAITED');
    expect(awaited!.fy).toBe('2025-26');
    expect(awaited!.explanation).toContain('The FY 2025-26 accounts were due by 30 Oct 2026 and the annual return by 29 Nov 2026');
  });

  it('builds the coverage checklist from FY 2016-17 to FY 2025-26', () => {
    const cov = s.dataQualityReport.coverage;
    expect(cov.map((r) => r.fy)).toEqual([
      '2016-17', '2017-18', '2018-19', '2019-20', '2020-21', '2021-22', '2022-23', '2023-24', '2024-25', '2025-26',
    ]);
    expect(cov.map((r) => r.accounts.status)).toEqual([
      'found', 'found', 'found', 'found', 'missing', 'found', 'found', 'found', 'found', 'awaited',
    ]);
    expect(cov.find((r) => r.fy === '2021-22')!.accounts.recordId).toBe('S1171');
  });

  it('with no as-of date, treats FY 2024-25 return as not yet due and stops at FY 2024-25', () => {
    const early = story(sample, null);
    expect(early.asOf).toBe('2025-10-30');
    const cov = early.dataQualityReport.coverage;
    expect(cov[cov.length - 1]!.fy).toBe('2024-25');
    expect(cov[cov.length - 1]!.annualReturn.status).toBe('not_yet_due');
  });
});

describe('7. null financial_year events → Indian FY from filing date', () => {
  it.each([
    ['S1001', '2016-17'],
    ['S1077', '2018-19'],
    ['S1102', '2019-20'],
    ['S1130', '2020-21'],
    ['S1131', '2020-21'],
    ['S1190', '2019-20'],
  ])('%s → FY %s (derived)', (id, fy) => {
    expect(byKey(id).fy).toBe(fy);
    expect(byKey(id).fySource).toBe('derived');
  });

  it('notes this once, as info, since it is expected', () => {
    const [issue, ...rest] = issuesBy('FY_DERIVED');
    expect(rest).toEqual([]);
    expect(issue!.severity).toBe('info');
    expect(issue!.recordIds).toEqual(['S1001', 'S1077', 'S1102', 'S1130', 'S1131', 'S1190']);
  });

  it('keeps reported years as reported', () => {
    expect(byKey('S1014').fySource).toBe('reported');
  });
});

describe('8. impossible loan dates: S1190 repaid before S1102 registered', () => {
  it('raises a conflict naming both records and dates', () => {
    const [issue, ...rest] = issuesBy('LOAN_REPAID_BEFORE_REGISTERED');
    expect(rest).toEqual([]);
    expect(issue!.severity).toBe('conflict');
    expect(issue!.recordIds).toEqual(['S1102', 'S1190']);
    expect(issue!.explanation).toContain('₹1.2 Cr loan from Sample Bank repaid on 30 Jun 2019, before it was registered on 20 Jan 2020');
  });

  it('marks the loan "unclear" rather than repaid', () => {
    expect(s.loans).toEqual([
      {
        registeredId: 'S1102',
        repaidIds: ['S1190'],
        lender: 'Sample Bank',
        amountInr: 12_000_000,
        registeredOn: '2020-01-20',
        repaidOn: '2019-06-30',
        status: 'unclear',
      },
    ]);
  });

  it('shows the repayment under the loan, not at its own date', () => {
    const events = s.yearlyStory.flatMap((y) => y.events);
    expect(events.some((e) => e.recordIds.includes('S1190'))).toBe(false);
    const loan = events.find((e) => e.recordIds.includes('S1102'))!;
    expect(loan.title).toBe('Loan registered with Sample Bank');
    expect(loan.severity).toBe('conflict');
    expect(loan.related).toEqual([
      {
        recordId: 'S1190',
        text: 'Repayment recorded on 30 Jun 2019, before this loan was registered. Status unclear.',
        severity: 'conflict',
      },
    ]);
  });
});

describe('9. yearly story & summary', () => {
  it('runs oldest first, FY 2016-17 to FY 2024-25 with no gaps in the year list', () => {
    expect(s.yearlyStory.map((y) => y.shortLabel)).toEqual([
      'FY17', 'FY18', 'FY19', 'FY20', 'FY21', 'FY22', 'FY23', 'FY24', 'FY25',
    ]);
  });

  it('marks FY 2016-17 as a part year (about 8½ months)', () => {
    expect(year('2016-17').isPartial).toBe(true);
    expect(year('2016-17').headline).toBe('First (part) year: revenue ₹18.4 L, loss ₹3.1 L.');
    expect(issuesBy('PARTIAL_FIRST_YEAR')[0]!.explanation).toContain('about 8½ months');
  });

  it('groups the same-day director changes into one board change', () => {
    const events = year('2020-21').events;
    expect(events).toHaveLength(1);
    expect(events[0]!.kind).toBe('board_change');
    expect(events[0]!.title).toBe('Board change: Farah Khan replaced Arvind Rao');
    expect(events[0]!.recordIds.sort()).toEqual(['S1130', 'S1131']);
  });

  it('describes the share allotment and keeps capital neutral', () => {
    expect(year('2018-19').events.map((e) => [e.title, e.detail])).toEqual([
      ['New shares issued', '15,000 shares for ₹45 L (₹300 a share)'],
    ]);
    expect(year('2016-17').events[0]!.detail).toBe('First directors: Meera Joshi and Arvind Rao · Capital recorded: ₹1 L');
  });

  it('writes the 60-second summary with "reported years" made explicit', () => {
    expect(s.summary.sentence).toBe(
      'Tarangini Packaging Private Limited grew from ₹18.4 L revenue in FY 2016-17, its first (part) year, to ₹11.25 Cr in FY 2024-25. ' +
        'It made a profit in 6 of 8 reported years, including each of the last 4. ' +
        'No accounts were found for FY 2020-21.',
    );
  });

  it('computes KPIs from corrected figures', () => {
    const k = s.summary.kpis;
    expect(k).toMatchObject({
      latestFy: '2024-25',
      yearsActive: 10,
      latestRevenueInr: 112_460_000,
      latestProfitInr: 10_230_000,
      marginPct: 9.1,
      profitableYears: 6,
      reportedYears: 8,
      profitStreak: 4,
      accountsFound: 8,
      accountsExpected: 9,
      annualReturnsNotFound: 6,
      issuesToReview: 5,
      currentDirectors: ['Meera Joshi', 'Farah Khan'],
      latestShareholders: { fy: '2022-23', count: 5 },
    });
    expect(k.growth!.fromFy).toBe('2021-22');
    expect(k.growth!.multiple).toBeCloseTo(2.7236, 3);
  });
});

describe('10. copy for the transparency panel and raw table', () => {
  it('gives every issue a plain "why it matters" line', () => {
    for (const i of s.dataQualityReport.issues) expect(i.impact.length).toBeGreaterThan(20);
    expect(issuesBy('UNIT_SUSPECTED')[0]!.impact).toContain('nearly collapsed');
  });

  it('summarises filings exactly as filed', async () => {
    const { filingSummary } = await import('../copy');
    expect(filingSummary(byKey('S1239'))).toBe('Revenue ₹8.91 lakh · profit ₹0.77 lakh');
    expect(filingSummary(byKey('S1014'))).toBe('Revenue ₹18,40,000 · loss ₹3,10,000');
    expect(filingSummary(byKey('S1205'))).toBe('5 shareholders');
    expect(filingSummary(byKey('S1102'))).toBe('Loan registered with Sample Bank · ₹1.2 Cr');
  });
});

describe('11. ordering of copies', () => {
  it('lists the record we use before its duplicate', () => {
    expect(s.filings.filter((f) => f.id === 'S1081').map((f) => f.status)).toEqual(['active', 'duplicate']);
  });
});
