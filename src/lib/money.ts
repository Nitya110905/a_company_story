import type { Unit } from './types';

/** Number of decimal places each unit shifts by: 1 lakh = 10^5, 1 crore = 10^7. */
export const UNIT_DIGITS: Record<Unit, number> = { rupees: 0, lakhs: 5, crores: 7 };
export const UNIT_FACTOR: Record<Unit, number> = { rupees: 1, lakhs: 100_000, crores: 10_000_000 };

/**
 * Converts a figure in `unit` to whole rupees using exact decimal arithmetic.
 * 96.4 lakhs → 9,640,000 (not 9,640,000.000000001). Fractions of a rupee round
 * half away from zero. Returns null for non-finite or unsafe values.
 */
export function toRupees(value: number, unit: Unit): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const digits = UNIT_DIGITS[unit];
  const negative = value < 0;
  const text = Math.abs(value).toString();

  let whole: bigint;
  if (/e/i.test(text)) {
    // Very large or very small numbers: no exact decimal string available.
    const r = Math.round(Math.abs(value) * 10 ** digits);
    if (!Number.isSafeInteger(r)) return null;
    whole = BigInt(r);
  } else {
    const [intPart = '0', fracPart = ''] = text.split('.');
    const shifted = (fracPart + '0'.repeat(digits)).slice(0, digits);
    const remainder = fracPart.slice(digits);
    whole = BigInt(intPart + shifted);
    if (remainder.length > 0 && remainder.charCodeAt(0) >= 53 /* '5' */) whole += 1n;
  }

  const n = Number(whole);
  if (!Number.isSafeInteger(n)) return null;
  return negative && n !== 0 ? -n : n;
}

// ── Formatting ──────────────────────────────────────────────────────────────

const MINUS = '\u2212';

/** Indian digit grouping: 1840000 → "18,40,000". Integer input. */
export function groupIndian(n: number): string {
  const s = String(Math.trunc(Math.abs(n)));
  if (s.length <= 3) return s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

export interface FormatOptions {
  /** Force a unit, or pick one from the size of the number (default). */
  unit?: 'auto' | Unit;
  /** Maximum decimals for lakh/crore figures (trailing zeros are dropped). Default 2. */
  maxDecimals?: number;
  /** Prefix positive numbers with "+" (for changes). */
  signed?: boolean;
}

function scaledUnits(abs: number, unit: Unit, maxDecimals: number): number {
  const p = 10 ** maxDecimals;
  return Math.round((abs * p) / UNIT_FACTOR[unit]) / p;
}

/** Picks the unit after rounding, so 99,99,999 shows as "₹1 Cr", not "₹100 L". */
function pickUnit(abs: number, maxDecimals: number): Unit {
  if (scaledUnits(abs, 'crores', maxDecimals) >= 1) return 'crores';
  if (Math.round(abs) >= 100_000) return 'lakhs';
  return 'rupees';
}

/**
 * Compact Indian format: ₹18.4 L, ₹11.25 Cr, −₹3.1 L, ₹999.
 * Input is whole rupees.
 */
export function formatINR(rupees: number, opts: FormatOptions = {}): string {
  if (typeof rupees !== 'number' || !Number.isFinite(rupees)) return '—';
  const { unit = 'auto', maxDecimals = 2, signed = false } = opts;
  const abs = Math.abs(rupees);
  const chosen = unit === 'auto' ? pickUnit(abs, maxDecimals) : unit;
  const isZero = chosen === 'rupees' ? Math.round(abs) === 0 : scaledUnits(abs, chosen, maxDecimals) === 0;
  const sign = isZero ? '' : rupees < 0 ? MINUS : signed ? '+' : '';

  if (chosen === 'rupees') return `${sign}₹${groupIndian(Math.round(abs))}`;

  const value = scaledUnits(abs, chosen, maxDecimals);
  const [intPart = '0', frac = ''] = value.toFixed(maxDecimals).split('.');
  const trimmed = frac.replace(/0+$/, '');
  const num = groupIndian(Number(intPart)) + (trimmed ? `.${trimmed}` : '');
  return `${sign}₹${num} ${chosen === 'lakhs' ? 'L' : 'Cr'}`;
}

/** Full rupees with Indian grouping: ₹18,40,000 / −₹3,10,000. */
export function formatINRFull(rupees: number): string {
  return formatINR(rupees, { unit: 'rupees' });
}

/** How a figure was written in the filing: "8.91 lakhs". */
export function formatAsFiled(value: number, unit: Unit): string {
  const num = Number.isInteger(value) ? groupIndian(value) : String(Math.abs(value));
  return `${value < 0 ? MINUS : ''}${num} ${unit}`;
}

/** 2.7236 → "2.7×" */
export const formatMultiple = (m: number) => `${(Math.round(m * 10) / 10).toString()}×`;

/** Percentage change from a to b, rounded to a whole number. null if a is 0. */
export function pctChange(from: number, to: number): number | null {
  if (from === 0) return null;
  return Math.round(((to - from) / Math.abs(from)) * 100);
}

// ── Chart axes ──────────────────────────────────────────────────────────────

/** Axis unit for a range: crores from ₹2 Cr, lakhs from ₹2 L, else rupees. Keeps tick labels short. */
export function pickAxisUnit(maxAbs: number): Unit {
  if (maxAbs >= 20_000_000) return 'crores';
  if (maxAbs >= 200_000) return 'lakhs';
  return 'rupees';
}

/**
 * Round-number axis ticks covering [min, max] (whole rupees), always including 0.
 * Steps are 1, 2, 2.5 or 5 × a power of ten, so labels read ₹3 Cr, ₹25 L, etc.
 */
export function niceScale(min: number, max: number, targetTicks = 5): { domain: [number, number]; ticks: number[] } {
  const lo = Math.min(0, min);
  const hi = Math.max(0, max);
  if (lo === hi) return { domain: [0, 1], ticks: [0] };
  const raw = (hi - lo) / Math.max(1, targetTicks - 1);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let t = start; t <= end + step / 2; t += step) ticks.push(Math.round(t));
  return { domain: [start, end], ticks };
}
