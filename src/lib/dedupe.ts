import type { Filing, Issue, StepResult } from './types';
import { makeIssue } from './copy';

/** JSON with object keys sorted, so key order doesn't affect comparison. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.keys(value as Record<string, unknown>)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * Content fingerprint: the original record with its date replaced by the
 * normalised ISO date, so "29/10/2019" and "2019-10-29" compare equal.
 */
export function fingerprint(f: Filing): string {
  return stableStringify({ ...f.raw, filed: f.filed });
}

/**
 * Records that share an id:
 * - identical content (after date normalisation) → keep one, mark the rest "duplicate".
 *   The kept copy is the one whose date was already ISO, else the first.
 * - different content → mark every copy "conflicting": shown, but kept out of figures.
 */
export function dedupeFilings(filings: Filing[]): StepResult {
  const groups = new Map<string, Filing[]>();
  for (const f of filings) {
    const g = groups.get(f.id);
    if (g) g.push(f);
    else groups.set(f.id, [f]);
  }

  const updates = new Map<string, Partial<Filing>>();
  const issues: Issue[] = [];

  for (const [id, group] of groups) {
    if (group.length < 2) continue;
    const prints = new Set(group.map(fingerprint));

    if (prints.size === 1) {
      const keeper = group.find((f) => f.dateFormat === 'iso') ?? group[0]!;
      for (const f of group) {
        if (f !== keeper) updates.set(f.key, { status: 'duplicate', duplicateOf: keeper.key });
      }
      issues.push(
        makeIssue('DUPLICATE_MERGED', { recordIds: [id], fy: keeper.fy }, {
          id,
          copies: group.length,
          datesAsGiven: group.map((f) => f.filedAsGiven),
        }),
      );
    } else {
      for (const f of group) updates.set(f.key, { status: 'conflicting' });
      issues.push(makeIssue('DUPLICATE_CONFLICT', { recordIds: [id] }, { id, copies: group.length }));
    }
  }

  return {
    filings: filings.map((f) => {
      const u = updates.get(f.key);
      return u ? { ...f, ...u } : f;
    }),
    issues,
  };
}
