/**
 * Placeholder shown while the chart code (Recharts) downloads. It keeps roughly
 * the chart's height so the page below doesn't jump, and it must not import
 * anything from Recharts itself.
 */
export function ChartSkeleton() {
  return (
    <section
      aria-labelledby="chart-heading-loading"
      aria-busy="true"
      className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8"
    >
      <h2 id="chart-heading-loading" className="text-lg font-semibold tracking-tight text-slate-900">
        Revenue and profit
      </h2>
      <p className="mt-1 text-sm text-slate-500">Loading the chart…</p>
      <div className="mt-6 h-[480px] animate-pulse rounded-xl bg-slate-100 motion-reduce:animate-none" />
    </section>
  );
}
