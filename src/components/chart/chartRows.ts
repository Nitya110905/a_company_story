import {
  niceScale,
  pickAxisUnit,
  type ChartPoint,
  type CompanyStory,
  type FinancialView,
  type Filing,
  type RevisionRecord,
  type Unit,
} from '../../lib';

/** One x-axis slot. Presentation only: every number comes from the pipeline. */
export interface ChartRow extends ChartPoint {
  /** Value drawn for the current view (null = gap). */
  revenue: number | null;
  profit: number | null;
  /** The official accounts filing for the year, if any. */
  filing: Filing | null;
  revisions: RevisionRecord[];
}

export function buildChartRows(story: CompanyStory, view: FinancialView): ChartRow[] {
  return story.chartSeries.map((p) => {
    const year = story.yearlyStory.find((y) => y.fy === p.fy);
    const filing = year?.financials.recordId
      ? (story.filings.find((f) => f.id === year.financials.recordId && f.status === 'active') ?? null)
      : null;
    return {
      ...p,
      revenue: view === 'asFiled' ? p.revenueAsFiledInr : p.revenueInr,
      profit: view === 'asFiled' ? p.profitAsFiledInr : p.profitInr,
      filing,
      revisions: year?.financials.revisions ?? [],
    };
  });
}

export interface AxisSpec {
  unit: Unit;
  domain: [number, number];
  ticks: number[];
}

/**
 * Axes are computed from BOTH views (corrected and as filed), so flipping the
 * "Show as filed" switch never rescales the chart: the drop stays visible.
 */
export function buildAxes(series: ChartPoint[]): { revenue: AxisSpec; profit: AxisSpec } {
  const vals = (pick: (p: ChartPoint) => (number | null)[]) =>
    series.flatMap(pick).filter((v): v is number => v !== null);

  const revenue = vals((p) => [p.revenueInr, p.revenueAsFiledInr]);
  const profit = vals((p) => [p.profitInr, p.profitAsFiledInr]);

  const spec = (values: number[], ticks: number): AxisSpec => {
    const min = Math.min(0, ...values);
    const max = Math.max(0, ...values);
    return { unit: pickAxisUnit(Math.max(Math.abs(min), Math.abs(max))), ...niceScale(min, max, ticks) };
  };
  return { revenue: spec(revenue, 6), profit: spec(profit, 5) };
}
