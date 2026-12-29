import type { Filing, FilingDetails, FilingKind, InputError, Issue, RejectedRecord } from './types';
import { isValidFy, parseFilingDate } from './dates';
import { toRupees } from './money';
import { parseUnit } from './units';
import { makeIssue } from './copy';
import { inputError } from './parse';

export const UNNAMED_COMPANY = 'Unnamed company';

export interface ValidDocument {
  company: string;
  note: string | null;
  filings: Filing[];
  issues: Issue[];
  rejected: RejectedRecord[];
}

export type ValidateResult = { ok: true; doc: ValidDocument } | { ok: false; error: InputError };

const FORM_KINDS: Record<string, FilingKind> = {
  incorporation: 'incorporation',
  accounts: 'accounts',
  'annual return': 'annual_return',
  'share allotment': 'share_allotment',
  'loan registered': 'loan_registered',
  'loan repaid': 'loan_repaid',
  'director left': 'director_left',
  'director joined': 'director_joined',
};

export function formKind(form: string): FilingKind {
  return FORM_KINDS[form.trim().toLowerCase().replace(/\s+/g, ' ')] ?? 'other';
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Non-empty trimmed string, else null. */
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

/** Finite number, else null. */
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Whole rupees from a field already in rupees (capital_inr, amount_inr, …). */
const rupeeField = (v: unknown): number | null => {
  const n = num(v);
  return n === null ? null : toRupees(n, 'rupees');
};

/** Whole, non-negative count (shares, shareholders). */
const countField = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && Number.isInteger(n) && n >= 0 ? n : null;
};

type RecordResult = { ok: true; filing: Filing } | { ok: false; rejected: RejectedRecord };

/**
 * Checks one record. Required everywhere: id, form and a readable filing date.
 * Accounts also need a known unit plus numeric revenue and profit, since without
 * them there's nothing to show. Optional fields that are malformed become null
 * rather than rejecting the record.
 */
export function validateRecord(raw: unknown, index: number): RecordResult {
  if (!isPlainObject(raw)) {
    return { ok: false, rejected: { index, id: null, reasons: ['it isn’t an object with fields'] } };
  }

  const reasons: string[] = [];
  const id = str(raw.id) ?? (typeof raw.id === 'number' && Number.isFinite(raw.id) ? String(raw.id) : null);
  const form = str(raw.form);
  const date = parseFilingDate(raw.filed);

  if (!id) reasons.push('it has no "id"');
  if (!form) reasons.push('it has no "form" (filing type)');
  if (raw.filed === undefined || raw.filed === null || raw.filed === '') reasons.push('it has no "filed" date');
  else if (!date) reasons.push(`its date "${String(raw.filed).slice(0, 30)}" isn’t a real date in YYYY-MM-DD or DD/MM/YYYY form`);

  const kind = form ? formKind(form) : 'other';
  let details: FilingDetails | null = null;

  switch (kind) {
    case 'accounts': {
      const unit = parseUnit(raw.unit);
      const revenue = num(raw.revenue);
      const profit = num(raw.profit);
      if (raw.unit === undefined) reasons.push('it has no "unit"');
      else if (!unit) reasons.push(`its unit "${String(raw.unit).slice(0, 20)}" isn’t rupees, lakhs or crores`);
      if (revenue === null) reasons.push('its "revenue" isn’t a number');
      if (profit === null) reasons.push('its "profit" isn’t a number');
      if (unit && revenue !== null && profit !== null) {
        const r = toRupees(revenue, unit);
        const p = toRupees(profit, unit);
        if (r === null || p === null) reasons.push('its figures are too large to handle');
        else {
          details = {
            kind,
            unit,
            revenueAsFiled: revenue,
            profitAsFiled: profit,
            reported: { revenueInr: r, profitInr: p },
            correction: null,
            revisions: [],
          };
        }
      }
      break;
    }
    case 'incorporation':
      details = {
        kind,
        directors: Array.isArray(raw.directors) ? raw.directors.map(str).filter((d): d is string => d !== null) : [],
        capitalInr: rupeeField(raw.capital_inr),
      };
      break;
    case 'annual_return':
      details = { kind, shareholders: countField(raw.shareholders) };
      break;
    case 'share_allotment':
      details = { kind, shares: countField(raw.shares), raisedInr: rupeeField(raw.raised_inr) };
      break;
    case 'loan_registered':
    case 'loan_repaid':
      details = { kind, lender: str(raw.lender), amountInr: rupeeField(raw.amount_inr) };
      break;
    case 'director_left':
    case 'director_joined':
      details = { kind, name: str(raw.name) };
      break;
    case 'other':
      details = { kind };
      break;
  }

  if (reasons.length || !id || !form || !date || !details) {
    return { ok: false, rejected: { index, id, reasons } };
  }

  const fy = isValidFy(raw.financial_year) ? raw.financial_year : null;
  return {
    ok: true,
    filing: {
      key: id,
      id,
      form,
      kind,
      filed: date.iso,
      filedAsGiven: String(raw.filed),
      dateFormat: date.format,
      dateAmbiguous: date.ambiguous,
      fy,
      fySource: fy ? 'reported' : 'none',
      note: str(raw.note),
      status: 'active',
      duplicateOf: null,
      supersededBy: null,
      details,
      issueIds: [],
      raw: Object.freeze({ ...raw }),
    },
  };
}

/**
 * Checks the document's shape. Fatal problems (not an object, no filings list)
 * return an InputError; everything else is reported as issues and the readable
 * records are kept.
 */
export function validateDocument(data: unknown): ValidateResult {
  if (!isPlainObject(data)) {
    const what = Array.isArray(data) ? 'a list' : data === null ? 'empty (null)' : `a ${typeof data}`;
    return {
      ok: false,
      error: inputError('NOT_AN_OBJECT', 'This isn’t in the expected layout', `We expected an object with "company" and "filings", but this is ${what}.`, {
        hint: 'Wrap your records like this: { "company": "…", "filings": [ … ] }',
      }),
    };
  }

  if (!('filings' in data)) {
    return {
      ok: false,
      error: inputError('MISSING_FIELD', 'No filings list', 'The data needs a "filings" list, even if it’s empty.', {
        path: 'filings',
        hint: 'Add "filings": [] alongside "company".',
      }),
    };
  }
  if (!Array.isArray(data.filings)) {
    return {
      ok: false,
      error: inputError('INVALID_FIELD', '"filings" isn’t a list', `"filings" should be a list in square brackets, but it’s ${data.filings === null ? 'null' : `a ${typeof data.filings}`}.`, {
        path: 'filings',
      }),
    };
  }

  const issues: Issue[] = [];
  const company = str(data.company);
  if (!company) issues.push(makeIssue('MISSING_COMPANY_NAME', {}, {}));
  if (data.filings.length === 0) issues.push(makeIssue('NO_FILINGS', {}, {}));

  const filings: Filing[] = [];
  const rejected: RejectedRecord[] = [];
  const seen = new Map<string, number>();

  data.filings.forEach((raw, index) => {
    const r = validateRecord(raw, index);
    if (!r.ok) {
      rejected.push(r.rejected);
      issues.push(
        makeIssue('RECORD_REJECTED', { recordIds: r.rejected.id ? [r.rejected.id] : [], idSuffix: `#${index}` }, {
          index,
          id: r.rejected.id,
          reasons: r.rejected.reasons,
        }),
      );
      return;
    }
    const n = (seen.get(r.filing.id) ?? 0) + 1;
    seen.set(r.filing.id, n);
    const filing = n === 1 ? r.filing : { ...r.filing, key: `${r.filing.id}#${n}` };
    if (filing.kind === 'other' && n === 1) {
      issues.push(makeIssue('UNKNOWN_FORM', { recordIds: [filing.id] }, { form: filing.form }));
    }
    filings.push(filing);
  });

  return {
    ok: true,
    doc: { company: company ?? UNNAMED_COMPANY, note: str(data.note), filings, issues, rejected },
  };
}
