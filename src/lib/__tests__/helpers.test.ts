import { describe, expect, it } from 'vitest';
import { fyOf, fyShortLabel, isValidFy, parseFilingDate, toIsoDate, wholeYearsBetween } from '../dates';
import { formatINR, formatINRFull, groupIndian, niceScale, pickAxisUnit, toRupees } from '../money';
import { parseUnit } from '../units';
import { clip } from '../copy';

describe('parseFilingDate', () => {
  it.each([
    ['2019-10-29', { iso: '2019-10-29', format: 'iso', ambiguous: false }],
    ['29/10/2019', { iso: '2019-10-29', format: 'dmy', ambiguous: false }],
    ['5/6/2019', { iso: '2019-06-05', format: 'dmy', ambiguous: true }],
    ['06/06/2019', { iso: '2019-06-06', format: 'dmy', ambiguous: false }],
    ['29-10-2019', { iso: '2019-10-29', format: 'dmy', ambiguous: false }],
    [' 2020-02-29 ', { iso: '2020-02-29', format: 'iso', ambiguous: false }],
  ])('%s', (input, expected) => expect(parseFilingDate(input)).toEqual(expected));

  it.each(['2019-02-29', '31/02/2019', '2019-13-01', '10/29/2019', '2019/10/29', '', 'soon', 20191029, null])(
    'rejects %j',
    (input) => expect(parseFilingDate(input)).toBeNull(),
  );
});

describe('Indian financial year', () => {
  it.each([
    ['2019-03-31', '2018-19'],
    ['2019-04-01', '2019-20'],
    ['2016-07-11', '2016-17'],
    ['2020-01-20', '2019-20'],
    ['2000-02-01', '1999-00'],
  ])('%s → %s', (date, fy) => expect(fyOf(date)).toBe(fy));

  it('validates and labels years', () => {
    expect(isValidFy('2016-17')).toBe(true);
    expect(isValidFy('1999-00')).toBe(true);
    expect(isValidFy('2016-18')).toBe(false);
    expect(isValidFy('FY20')).toBe(false);
    expect(fyShortLabel('2016-17')).toBe('FY17');
    expect(fyShortLabel('1999-00')).toBe('FY00');
  });
});

describe('toRupees: exact decimal conversion', () => {
  it.each([
    [96.4, 'lakhs', 9_640_000],
    [214.7, 'lakhs', 21_470_000],
    [1124.6, 'lakhs', 112_460_000],
    [-22.6, 'lakhs', -2_260_000],
    [0.77, 'lakhs', 77_000],
    [8.91, 'crores', 89_100_000],
    [6.38, 'crores', 63_800_000],
    [1_840_000, 'rupees', 1_840_000],
    [0.123456789, 'crores', 1_234_568], // rounds half up at the rupee
    [-0, 'lakhs', 0],
  ] as const)('%d %s → %d', (value, unit, expected) => {
    const r = toRupees(value, unit);
    expect(r).toBe(expected);
    expect(Object.is(r, -0)).toBe(false);
  });

  it('rejects non-finite and unsafe values', () => {
    expect(toRupees(Number.NaN, 'lakhs')).toBeNull();
    expect(toRupees(Infinity, 'rupees')).toBeNull();
    expect(toRupees(1e300, 'crores')).toBeNull();
  });
});

describe('formatINR', () => {
  it.each([
    [0, '₹0'],
    [999, '₹999'],
    [99_999, '₹99,999'],
    [100_000, '₹1 L'],
    [1_840_000, '₹18.4 L'],
    [-310_000, '\u2212₹3.1 L'],
    [9_999_999, '₹1 Cr'], // rounds up into crores, not "₹100 L"
    [10_000_000, '₹1 Cr'],
    [112_460_000, '₹11.25 Cr'],
    [1_000_000_000_000, '₹1,00,000 Cr'],
  ])('%d → %s', (n, s) => expect(formatINR(n)).toBe(s));

  it('signs changes', () => {
    expect(formatINR(1_000_000, { signed: true })).toBe('+₹10 L');
    expect(formatINR(-170_000, { signed: true })).toBe('\u2212₹1.7 L');
    expect(formatINR(0, { signed: true })).toBe('₹0');
  });

  it('can force a unit and full rupees', () => {
    expect(formatINR(891_000, { unit: 'crores' })).toBe('₹0.09 Cr');
    expect(formatINR(112_460_000, { unit: 'lakhs' })).toBe('₹1,124.6 L');
    expect(formatINRFull(1_840_000)).toBe('₹18,40,000');
    expect(formatINR(Number.NaN)).toBe('—');
  });

  it('groups digits the Indian way', () => {
    expect(groupIndian(123)).toBe('123');
    expect(groupIndian(1234)).toBe('1,234');
    expect(groupIndian(12_000_000)).toBe('1,20,00,000');
  });
});

describe('parseUnit', () => {
  it.each([
    ['lakhs', 'lakhs'], ['Lakh', 'lakhs'], [' lacs ', 'lakhs'], ['Crores', 'crores'], ['cr', 'crores'],
    ['rupees', 'rupees'], ['INR', 'rupees'], ['thousands', null], [5, null],
  ])('%j → %j', (input, unit) => expect(parseUnit(input)).toBe(unit));
});

describe('chart axis helpers', () => {
  it('picks a short axis unit', () => {
    expect(pickAxisUnit(112_460_000)).toBe('crores');
    expect(pickAxisUnit(10_230_000)).toBe('lakhs');
    expect(pickAxisUnit(90_000)).toBe('rupees');
  });

  it('builds round ticks that include zero and cover the data', () => {
    expect(niceScale(0, 112_460_000, 6)).toEqual({
      domain: [0, 125_000_000],
      ticks: [0, 25_000_000, 50_000_000, 75_000_000, 100_000_000, 125_000_000],
    });
    const profit = niceScale(-2_260_000, 10_230_000);
    expect(profit.ticks).toContain(0);
    expect(profit.domain[0]).toBeLessThanOrEqual(-2_260_000);
    expect(profit.domain[1]).toBeGreaterThanOrEqual(10_230_000);
    expect(niceScale(0, 0)).toEqual({ domain: [0, 1], ticks: [0] });
  });
});

describe('date helpers', () => {
  it('formats a local Date as ISO and counts whole years', () => {
    expect(toIsoDate(new Date(2026, 11, 29))).toBe('2026-12-29');
    expect(wholeYearsBetween('2016-07-11', '2026-12-29')).toBe(10);
    expect(wholeYearsBetween('2016-07-11', '2026-07-10')).toBe(9);
  });
});

describe('clip', () => {
  it('leaves short text alone and cuts long text at a word boundary', () => {
    expect(clip('Tarangini Packaging', 80)).toBe('Tarangini Packaging');
    expect(clip('Shree Mahalakshmi Corrugated Boxes, Flexible Laminates, Specialty Paperboard and Sustainable', 80)).toBe(
      'Shree Mahalakshmi Corrugated Boxes, Flexible Laminates, Specialty Paperboard…',
    );
    expect(clip('x'.repeat(100), 10)).toBe(`${'x'.repeat(9)}…`);
  });
});
