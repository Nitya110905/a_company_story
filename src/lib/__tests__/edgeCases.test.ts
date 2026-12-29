/**
 * What the "Load / Paste Custom JSON" control can throw at the pipeline.
 * Rule: never throw; either a CompanyStory or a friendly InputError.
 */
import { describe, expect, it } from 'vitest';
import { runPipeline } from '../pipeline';
import { MAX_INPUT_CHARS, safeParse } from '../parse';
import type { CompanyStory, InputError } from '../types';

const ok = (input: unknown, asOf?: string): CompanyStory => {
  const r = runPipeline(input, asOf ? { asOf } : {});
  if (!r.ok) throw new Error(`expected ok, got ${r.error.code}: ${r.error.message}`);
  return r.story;
};
const fail = (input: unknown): InputError => {
  const r = runPipeline(input);
  if (r.ok) throw new Error('expected an error');
  return r.error;
};

const accounts = (id: string, fy: string, filed: string, revenue: number, profit: number, unit = 'lakhs') => ({
  id, form: 'Accounts', filed, financial_year: fy, unit, revenue, profit,
});

describe('empty input', () => {
  it.each([[''], ['   \n\t  '], ['\uFEFF'], [undefined], [null]])('%j → EMPTY_INPUT', (input) => {
    const e = fail(input);
    expect(e.code).toBe('EMPTY_INPUT');
    expect(e.title).toBe('Nothing to read');
    expect(e.message).toBe('Paste some JSON or choose a file to begin.');
  });

  it('an empty filings list is fine: empty story, calm message', () => {
    const s = ok('{"company": "Blank Co", "filings": []}');
    expect(s.filings).toEqual([]);
    expect(s.yearlyStory).toEqual([]);
    expect(s.chartSeries).toEqual([]);
    expect(s.asOf).toBeNull();
    expect(s.summary.sentence).toBe("We couldn't find any financial statements for Blank Co yet.");
    expect(s.summary.kpis).toMatchObject({ latestRevenueInr: null, reportedYears: 0, accountsExpected: 0, growth: null });
    expect(s.dataQualityReport.issues.map((i) => i.code)).toEqual(['NO_FILINGS']);
  });
});

describe('malformed JSON', () => {
  it('truncated input → INVALID_JSON pointing at the end', () => {
    const e = fail('{"company": "X", "filings": [');
    expect(e.code).toBe('INVALID_JSON');
    expect(e.title).toBe("This isn't valid JSON");
    expect(e.line).toBe(1);
    expect(e.column).toBe(30); // just past the last character
    expect(e.hint).toMatch(/missing comma, quote or bracket/);
    expect(e.detail).toBeTruthy();
  });

  it('reports the line of a missing comma in multi-line input', () => {
    const text = '{\n  "company": "X",\n  "filings": [\n    { "id": "A" "form": "Accounts" }\n  ]\n}';
    const e = fail(text);
    expect(e.code).toBe('INVALID_JSON');
    expect(e.line).toBe(4);
    expect(e.message).toContain('line 4');
  });

  it('trailing comma, single quotes and plain text are all rejected politely', () => {
    for (const bad of ['[1,]', "{'company': 'X'}", 'hello world', '{"a":}']) {
      const e = fail(bad);
      expect(e.code).toBe('INVALID_JSON');
      expect(e.message.startsWith("We couldn't read the data.")).toBe(true);
    }
  });

  it('accepts JSON that starts with a byte-order mark', () => {
    expect(safeParse('\uFEFF{"filings": []}').ok).toBe(true);
  });

  it('refuses input over the size limit', () => {
    const e = fail(' '.repeat(MAX_INPUT_CHARS) + '{}');
    expect(e.code).toBe('INPUT_TOO_LARGE');
  });
});

describe('wrong shape / missing required fields', () => {
  it.each([
    ['null', 'empty (null)'],
    ['[]', 'a list'],
    ['"text"', 'a string'],
    ['42', 'a number'],
  ])('%s → NOT_AN_OBJECT (%s)', (input, what) => {
    const e = fail(input);
    expect(e.code).toBe('NOT_AN_OBJECT');
    expect(e.message).toContain(what);
    expect(e.hint).toContain('"filings"');
  });

  it('no "filings" → MISSING_FIELD with its path', () => {
    const e = fail('{"company": "X"}');
    expect(e).toMatchObject({ code: 'MISSING_FIELD', path: 'filings', title: 'No filings list' });
  });

  it('"filings" not a list → INVALID_FIELD', () => {
    expect(fail('{"filings": {}}')).toMatchObject({ code: 'INVALID_FIELD', path: 'filings' });
    expect(fail('{"filings": null}').message).toContain('null');
  });

  it('missing company name → "Unnamed company" plus an info note', () => {
    const s = ok({ filings: [] });
    expect(s.company).toBe('Unnamed company');
    expect(s.dataQualityReport.issues.map((i) => i.code)).toContain('MISSING_COMPANY_NAME');
  });

  it('skips unreadable records, keeps the rest, and says why', () => {
    const s = ok({
      company: 'Mixed Co',
      filings: [
        accounts('A1', '2019-20', '2020-10-20', 100, 10),
        { form: 'Accounts', filed: '2021-10-20', financial_year: '2020-21', unit: 'lakhs', revenue: 1, profit: 1 },
        { id: 'A3', form: 'Director joined', filed: '31/02/2019', name: 'X' },
        accounts('A4', '2021-22', '2022-10-20', 100, 10, 'thousands'),
        { id: 'A5', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: '96.4', profit: 1 },
        42,
        { id: 'A7', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'crores', revenue: 1e300, profit: 0 },
      ],
    });
    expect(s.filings.map((f) => f.id)).toEqual(['A1']);
    const rejected = s.dataQualityReport.rejected;
    expect(rejected.map((r) => r.index)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(rejected[0]!.reasons).toEqual(['it has no "id"']);
    expect(rejected[1]!.reasons[0]).toContain('"31/02/2019" isn’t a real date');
    expect(rejected[2]!.reasons).toEqual(['its unit "thousands" isn’t rupees, lakhs or crores']);
    expect(rejected[3]!.reasons).toEqual(['its "revenue" isn’t a number']);
    expect(rejected[4]!.reasons).toEqual(['it isn’t an object with fields']);
    expect(rejected[5]!.reasons).toEqual(['its figures are too large to handle']);

    const errors = s.dataQualityReport.issues.filter((i) => i.code === 'RECORD_REJECTED');
    expect(errors).toHaveLength(6);
    expect(errors.every((i) => i.severity === 'error')).toBe(true);
    expect(errors[0]!.explanation).toBe('Record number 2 was skipped because it has no "id".');
    expect(new Set(errors.map((i) => i.id)).size).toBe(6);
  });
});

describe('very long strings', () => {
  const longName = `Tarangini ${'Packaging and Allied Industrial Solutions '.repeat(120)}Private Limited`;
  const longText = 'x'.repeat(20_000);

  it('keeps the full company name in the data but clips it inside sentences', () => {
    const s = ok({ company: longName, filings: [accounts('L1', '2019-20', '2020-10-20', 120.5, 8)] });
    expect(s.company).toBe(longName.trim());
    expect(s.summary.sentence.length).toBeLessThan(200);
    expect(s.summary.sentence).toContain('…');
  });

  it('survives long ids, forms, notes, lenders and director names', () => {
    const s = ok({
      company: 'Long Strings Ltd',
      note: longText,
      filings: [
        { id: 'INC', form: 'Incorporation', filed: '2019-04-01', financial_year: null, directors: [longText, 'B'], capital_inr: 100000 },
        { id: longText, form: 'Loan registered', filed: '2019-06-01', financial_year: null, lender: longText, amount_inr: 5e6 },
        { id: 'R1', form: longText, filed: '2019-07-01', financial_year: null, note: longText },
        { id: 'D1', form: 'Director joined', filed: '2019-08-01', financial_year: null, name: longText },
      ],
    });
    expect(s.note).toBe(longText);
    expect(s.filings.find((f) => f.id === 'R1')!.kind).toBe('other');
    // Every user-facing sentence stays short even though inputs are 20,000 characters.
    for (const i of s.dataQualityReport.issues) expect(i.explanation.length).toBeLessThan(400);
    for (const e of s.yearlyStory.flatMap((y) => y.events)) expect(e.title.length).toBeLessThan(120);
    expect(s.dataQualityReport.issues.map((i) => i.code)).toContain('UNKNOWN_FORM');
  });

  it('handles unicode names without splitting characters', () => {
    const name = '🏭'.repeat(200);
    const s = ok({ company: name, filings: [accounts('U1', '2019-20', '2020-10-20', 10, 1)] });
    expect(s.summary.sentence).not.toMatch(/\uD83C(?![\uDC00-\uDFFF])/); // no lone surrogate
  });
});

describe('data conflicts outside the sample', () => {
  it('same id, different content → both shown as conflicting, kept out of figures', () => {
    const s = ok({
      company: 'Conflict Co',
      filings: [accounts('S1', '2019-20', '2020-10-20', 100, 10), accounts('S1', '2019-20', '2020-10-20', 150, 10)],
    });
    expect(s.filings.map((f) => [f.key, f.status])).toEqual([
      ['S1', 'conflicting'],
      ['S1#2', 'conflicting'],
    ]);
    expect(s.dataQualityReport.issues.map((i) => i.code)).toContain('DUPLICATE_CONFLICT');
    expect(s.yearlyStory[0]!.financials.status).toBe('missing');
  });

  it('ambiguous DD/MM dates are read as day/month and flagged', () => {
    const s = ok({ company: 'Date Co', filings: [{ id: 'E1', form: 'Director joined', filed: '05/06/2019', name: 'A' }] });
    expect(s.filings[0]!.filed).toBe('2019-06-05');
    const issue = s.dataQualityReport.issues.find((i) => i.code === 'DATE_AMBIGUOUS')!;
    expect(issue.severity).toBe('adjusted');
    expect(issue.explanation).toBe(
      "05/06/2019 could mean 5 Jun 2019 or 6 May 2019. We've read it as day/month/year, the usual Indian format.",
    );
  });

  it('a valid repayment after its loan is "repaid" with no conflict', () => {
    const s = ok({
      company: 'Loan Co',
      filings: [
        { id: 'L1', form: 'Loan registered', filed: '2019-01-10', lender: 'Bank', amount_inr: 100 },
        { id: 'L2', form: 'Loan repaid', filed: '2020-01-10', lender: 'bank ', amount_inr: 100 },
      ],
    });
    expect(s.loans[0]!.status).toBe('repaid');
    expect(s.dataQualityReport.counts.conflict).toBe(0);
  });

  it('accounts dated before their year ended are flagged', () => {
    const s = ok({ company: 'Early Co', filings: [accounts('X1', '2019-20', '2019-12-01', 10, 1)] });
    expect(s.dataQualityReport.issues.map((i) => i.code)).toContain('FILED_BEFORE_YEAR_END');
  });

  it('an unresolvable outlier is flagged as a conflict, not "corrected"', () => {
    const s = ok({
      company: 'Odd Co',
      filings: [
        accounts('O1', '2019-20', '2020-10-20', 100, 10),
        accounts('O2', '2020-21', '2021-10-20', 0.02, 0.01), // ₹2,000: as crores still only ₹2 L, so no unit fits
        accounts('O3', '2021-22', '2022-10-20', 110, 10),
      ],
    });
    const codes = s.dataQualityReport.issues.map((i) => i.code);
    expect(codes).toContain('FIGURE_OUTLIER');
    expect(codes).not.toContain('UNIT_SUSPECTED');
  });
});

describe('never throws', () => {
  const nasty: unknown[] = [
    0, true, {}, [], 'null', '{"filings": [null, [], "x", {"id": {}}]}',
    { filings: [{ id: 'A', form: 'Accounts', filed: '2020-10-10', financial_year: '2019-20', unit: 'lakhs', revenue: Number.NaN, profit: 1 }] },
    { filings: [{ id: 'A', form: 'Accounts', filed: '2020-10-10', financial_year: '2019-20', unit: 'lakhs', revenue: -0, profit: 0 }] },
    { filings: [{ id: 'A', form: 'Incorporation', filed: '1000-01-01' }] },
    { filings: [{ id: 'A', form: 'Incorporation', filed: '2016-07-11', directors: 'not a list' }] },
    { company: 42, filings: [{ id: 7, form: 'Annual return', filed: '2020-11-01', financial_year: 'FY20', shareholders: -3 }] },
  ];
  it.each(nasty.map((n, i) => [i, n]))('case %i', (_i, input) => {
    expect(() => runPipeline(input, { asOf: '2026-12-29' })).not.toThrow();
  });
});
