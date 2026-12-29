/** Accepted year range: guards against absurd input creating huge year ranges. */
export const MIN_YEAR = 1850;
export const MAX_YEAR = 2200;

export interface ParsedDate {
  iso: string;
  format: 'iso' | 'dmy';
  /** Day and month could be swapped (both ≤ 12 and different). Read as DD/MM. */
  ambiguous: boolean;
}

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DMY_RE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

const pad2 = (n: number) => String(n).padStart(2, '0');

function isRealDate(y: number, m: number, d: number): boolean {
  if (y < MIN_YEAR || y > MAX_YEAR || m < 1 || m > 12 || d < 1) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/**
 * Parses YYYY-MM-DD or the Indian DD/MM/YYYY (also DD-MM-YYYY, DD.MM.YYYY).
 * Returns null for anything else, including impossible dates like 31/02/2019.
 */
export function parseFilingDate(input: unknown): ParsedDate | null {
  if (typeof input !== 'string') return null;
  const s = input.trim();

  const iso = ISO_RE.exec(s);
  if (iso) {
    const [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    return isRealDate(y, m, d) ? { iso: s, format: 'iso', ambiguous: false } : null;
  }

  const dmy = DMY_RE.exec(s);
  if (dmy) {
    const [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
    if (!isRealDate(y, m, d)) return null;
    return { iso: `${y}-${pad2(m)}-${pad2(d)}`, format: 'dmy', ambiguous: d <= 12 && m <= 12 && d !== m };
  }
  return null;
}

/** ISO strings compare correctly as text. */
export const compareIso = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Whole days from a to b (ISO dates). */
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number) as [number, number, number];
  const [by, bm, bd] = b.split('-').map(Number) as [number, number, number];
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

// ── Indian financial year (1 April – 31 March) ──────────────────────────────

const FY_RE = /^(\d{4})-(\d{2})$/;

/** "2016-17" is valid; "2016-18", "2016", "16-17" are not. */
export function isValidFy(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = FY_RE.exec(value);
  if (!m) return false;
  const start = Number(m[1]);
  return start >= MIN_YEAR && start < MAX_YEAR && Number(m[2]) === (start + 1) % 100;
}

export const fyFromStartYear = (start: number) => `${start}-${pad2((start + 1) % 100)}`;

export const fyStartYear = (fy: string) => Number(fy.slice(0, 4));

/** Financial year containing an ISO date: April onwards belongs to that year's FY. */
export function fyOf(iso: string): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  return fyFromStartYear(m >= 4 ? y : y - 1);
}

export const fyStartDate = (fy: string) => `${fyStartYear(fy)}-04-01`;
export const fyEndDate = (fy: string) => `${fyStartYear(fy) + 1}-03-31`;
export const nextFy = (fy: string) => fyFromStartYear(fyStartYear(fy) + 1);
export const prevFy = (fy: string) => fyFromStartYear(fyStartYear(fy) - 1);
export const compareFy = (a: string, b: string) => fyStartYear(a) - fyStartYear(b);

/** Inclusive list of financial years. Empty if from > to. */
export function fyRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let y = fyStartYear(from); y <= fyStartYear(to); y++) out.push(fyFromStartYear(y));
  return out;
}

/** "FY 2016-17" */
export const fyLabel = (fy: string) => `FY ${fy}`;
/** "FY17" (named after the year it ends, the common Indian shorthand). */
export const fyShortLabel = (fy: string) => `FY${pad2((fyStartYear(fy) + 1) % 100)}`;

/** "11 Jul 2016" */
export function formatDate(iso: string): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return `${d} ${months[m - 1]} ${y}`;
}

/** "December 2020" */
export function formatMonthYear(iso: string): string {
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${months[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

/** Local calendar date of a Date as YYYY-MM-DD (for passing "today" as asOf). */
export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Completed whole years from a to b (ISO dates). */
export function wholeYearsBetween(a: string, b: string): number {
  const years = Number(b.slice(0, 4)) - Number(a.slice(0, 4));
  return b.slice(5) < a.slice(5) ? years - 1 : years;
}
