import type { Filing, Issue, Money, RevisionRecord, StepResult } from './types';
import { compareIso } from './dates';
import { makeIssue } from './copy';

const REVISABLE = new Set<Filing['kind']>(['accounts', 'annual_return']);
const looksRevised = (f: Filing) => /revis|amend/i.test(f.note ?? '');

/** Latest first: later filing date, then an explicit "Revised" note, then the higher id. */
function newestFirst(a: Filing, b: Filing): number {
  return (
    compareIso(b.filed, a.filed) ||
    Number(looksRevised(b)) - Number(looksRevised(a)) ||
    (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)
  );
}

const minus = (a: Money, b: Money): Money => ({
  revenueInr: a.revenueInr - b.revenueInr,
  profitInr: a.profitInr - b.profitInr,
});

/**
 * One official filing per (form, financial year): the most recent one wins.
 * Earlier ones are marked "superseded" and, for accounts, attached to the
 * official record as revisions with the exact change (official − earlier).
 *
 * Matching is by form and year, not by the free-text "Revised" note, since a
 * revision isn't always labelled.
 */
export function resolveRevisions(filings: Filing[]): StepResult {
  const groups = new Map<string, Filing[]>();
  for (const f of filings) {
    if (f.status !== 'active' || !REVISABLE.has(f.kind) || !f.fy) continue;
    const k = `${f.kind}|${f.fy}`;
    const g = groups.get(k);
    if (g) g.push(f);
    else groups.set(k, [f]);
  }

  const updates = new Map<string, Filing>();
  const issues: Issue[] = [];

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const [official, ...older] = [...group].sort(newestFirst) as [Filing, ...Filing[]];
    const fy = official.fy!;

    for (const f of older) updates.set(f.key, { ...f, status: 'superseded', supersededBy: official.id });

    let officialMoney: Money | null = null;
    let revisions: RevisionRecord[] = [];
    if (official.details.kind === 'accounts') {
      officialMoney = official.details.reported;
      revisions = older.flatMap((f) =>
        f.details.kind === 'accounts'
          ? [{ id: f.id, filed: f.filed, reported: f.details.reported, delta: minus(officialMoney!, f.details.reported) }]
          : [],
      );
      updates.set(official.key, { ...official, details: { ...official.details, revisions } });
    }

    // Describe the change against the original (earliest) filing.
    const original = older[older.length - 1]!;
    const originalRevision = revisions.find((r) => r.id === original.id) ?? null;
    issues.push(
      makeIssue('REVISION_SUPERSEDED', { recordIds: [official.id, ...older.map((f) => f.id)], fy }, {
        kind: official.kind,
        fy,
        officialId: official.id,
        officialFiled: official.filed,
        original: { id: original.id, filed: original.filed, reported: originalRevision?.reported ?? null },
        official: officialMoney,
        delta: originalRevision?.delta ?? null,
        supersededIds: older.map((f) => f.id),
      }),
    );
  }

  return { filings: filings.map((f) => updates.get(f.key) ?? f), issues };
}
