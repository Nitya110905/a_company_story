import { useId, useMemo, useState, type ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
} from 'recharts';
import { formatDate, formatINR, type CompanyStory, type FinancialView, type Unit } from '../../lib';
import { buildAxes, buildChartRows, type AxisSpec, type ChartRow } from './chartRows';
import { ChartTooltip } from './ChartTooltip';
import { Switch } from '../ui/Switch';
import { AlertIcon, GapIcon, PencilIcon, RevisedIcon, TableIcon } from '../ui/Icons';

/** Mirrors the @theme tokens in index.css (SVG attributes can't read Tailwind classes). */
const C = {
  revenue: '#257de0',
  profit: '#00a888',
  loss: '#ec4647',
  adjusted: '#b45309',
  adjustedSoft: '#fef3c7',
  conflict: '#be123c',
  conflictSoft: '#ffe4e6',
  revised: '#334155',
  revisedSoft: '#f1f5f9',
  grid: '#e2e8f0',
  axis: '#64748b',
  hatch: '#cbd5e1',
};

const prefersReducedMotion =
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const unitWord: Record<Unit, string> = { rupees: '₹', lakhs: '₹ lakh', crores: '₹ crore' };

// ── Bar geometry ────────────────────────────────────────────────────────────

/** Rect with 4px rounded corners on the data end and a square base. */
function barPath(x: number, y: number, w: number, h: number, roundTop: boolean): string {
  const r = Math.max(0, Math.min(4, w / 2, h));
  if (roundTop) {
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }
  return `M${x},${y}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${x + w - r}Q${x + w},${y + h} ${x + w},${y + h - r}V${y}Z`;
}

/** Normalises Recharts' bar box (height can be negative for losses). Keeps tiny values visible. */
function box(p: BarShapeProps) {
  const top = Math.min(p.y, p.y + p.height);
  const height = Math.abs(p.height);
  return { x: p.x, top, width: p.width, height: Math.max(height, 2) };
}

function Marker({ cx, cy, tone, children }: { cx: number; cy: number; tone: 'adjusted' | 'conflict' | 'revised'; children: ReactNode }) {
  const fill = { adjusted: C.adjustedSoft, conflict: C.conflictSoft, revised: C.revisedSoft }[tone];
  const stroke = { adjusted: C.adjusted, conflict: C.conflict, revised: C.revised }[tone];
  return (
    <g aria-hidden="true" color={stroke}>
      <circle cx={cx} cy={cy} r={9} fill={fill} stroke={stroke} strokeWidth={1.25} />
      <g transform={`translate(${cx - 6} ${cy - 6})`}>{children}</g>
    </g>
  );
}

function revenueShape(view: FinancialView) {
  return function RevenueBar(p: BarShapeProps) {
    const row = p.payload as ChartRow;
    const { x, top, width, height } = box(p);
    const corrected = row.status === 'corrected';
    const cx = x + width / 2;
    const cy = top - 15;
    return (
      <g>
        <path
          d={barPath(x, top, width, height, true)}
          fill={C.revenue}
          fillOpacity={row.isPartial ? 0.5 : 1}
          stroke={corrected ? (view === 'asFiled' ? C.conflict : C.adjusted) : 'none'}
          strokeWidth={corrected ? 1.5 : 0}
          strokeDasharray={corrected ? '4 3' : undefined}
        />
        {corrected && view === 'corrected' && (
          <Marker cx={cx} cy={cy} tone="adjusted">
            <PencilIcon width={12} height={12} />
          </Marker>
        )}
        {corrected && view === 'asFiled' && (
          <Marker cx={cx} cy={cy} tone="conflict">
            <AlertIcon width={12} height={12} />
          </Marker>
        )}
        {row.revisions.length > 0 && (
          <Marker cx={cx} cy={corrected ? cy - 22 : cy} tone="revised">
            <RevisedIcon width={12} height={12} />
          </Marker>
        )}
      </g>
    );
  };
}

function profitShape(view: FinancialView) {
  return function ProfitBar(p: BarShapeProps) {
    const row = p.payload as ChartRow;
    const { x, top, width, height } = box(p);
    const negative = (row.profit ?? 0) < 0;
    const corrected = row.status === 'corrected';
    return (
      <path
        d={barPath(x, top, width, height, !negative)}
        fill={negative ? C.loss : C.profit}
        fillOpacity={row.isPartial ? 0.5 : 1}
        stroke={corrected ? (view === 'asFiled' ? C.conflict : C.adjusted) : 'none'}
        strokeWidth={corrected ? 1.5 : 0}
        strokeDasharray={corrected ? '4 3' : undefined}
      />
    );
  };
}

// ── Gap label ───────────────────────────────────────────────────────────────

function GapLabel({ viewBox }: { viewBox?: { x?: number; y?: number; width?: number; height?: number } }) {
  if (!viewBox) return null;
  const { x = 0, y = 0, width = 0, height = 0 } = viewBox;
  const cx = x + width / 2;
  const wide = width >= 84;
  const cy = y + height / 2;
  if (!wide) {
    // Narrow band (mobile): run the label vertically so it stays inside the slot.
    return (
      <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" transform={`rotate(-90 ${cx} ${cy})`} fill={C.axis} fontSize={11} fontWeight={500}>
        No accounts found
      </text>
    );
  }
  return (
    <text x={cx} y={cy} textAnchor="middle" fill={C.axis} fontSize={11} fontWeight={500}>
      <tspan x={cx} dy="-0.4em">No accounts</tspan>
      <tspan x={cx} dy="1.2em">found</tspan>
    </text>
  );
}

// ── Panels ──────────────────────────────────────────────────────────────────

/** Bare numbers on the axis ("2.5", "−25"); the unit is printed once above each panel. */
const tickFormatter = (unit: Unit) => (v: number) =>
  v === 0 ? '0' : formatINR(v, { unit, maxDecimals: 2 }).replace(/ (L|Cr)$/, '').replace('₹', '');

interface PanelProps {
  rows: ChartRow[];
  axis: AxisSpec;
  dataKey: 'revenue' | 'profit';
  height: number;
  hatchId: string;
  view: FinancialView;
  showTooltip: boolean;
}

function Panel({ rows, axis, dataKey, height, hatchId, view, showTooltip }: PanelProps) {
  const missing = rows.filter((r) => r.status === 'missing');
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} syncId="financials" margin={{ top: dataKey === 'revenue' ? 34 : 10, right: 4, bottom: dataKey === 'revenue' ? 10 : 0, left: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke={C.grid} />
        {missing.map((r) => (
          <ReferenceArea
            key={r.fy}
            x1={r.shortLabel}
            x2={r.shortLabel}
            fill={`url(#${hatchId})`}
            fillOpacity={1}
            stroke={C.hatch}
            strokeDasharray="3 3"
            ifOverflow="visible"
            label={dataKey === 'revenue' ? <GapLabel /> : undefined}
          />
        ))}
        <XAxis
          dataKey="shortLabel"
          tickLine={false}
          axisLine={{ stroke: C.grid }}
          tick={{ fill: C.axis, fontSize: 12 }}
          interval={0}
          hide={dataKey === 'revenue'}
        />
        <YAxis
          domain={axis.domain}
          ticks={axis.ticks}
          tickFormatter={tickFormatter(axis.unit)}
          tickLine={false}
          axisLine={false}
          tick={{ fill: C.axis, fontSize: 12 }}
          width={44}
          allowDataOverflow
        />
        <ReferenceLine y={0} stroke="#94a3b8" />
        <Tooltip
          cursor={{ fill: 'rgba(148, 163, 184, 0.14)' }}
          wrapperStyle={{ outline: 'none', zIndex: 10 }}
          allowEscapeViewBox={{ x: false, y: true }}
          content={({ active, label }) => {
            if (!showTooltip || !active) return null;
            const row = rows.find((r) => r.shortLabel === label);
            return row ? <ChartTooltip row={row} view={view} /> : null;
          }}
        />
        <Bar
          dataKey={dataKey}
          maxBarSize={24}
          shape={dataKey === 'revenue' ? revenueShape(view) : profitShape(view)}
          isAnimationActive={!prefersReducedMotion}
          animationDuration={450}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

// ── Legend & table ──────────────────────────────────────────────────────────

function LegendItem({ swatch, children }: { swatch: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      {swatch}
      <span>{children}</span>
    </li>
  );
}

function MarkerSwatch({ tone, children }: { tone: 'adjusted' | 'conflict' | 'revised'; children: ReactNode }) {
  const styles = {
    adjusted: 'border-adjusted bg-adjusted-soft text-adjusted',
    conflict: 'border-conflict bg-conflict-soft text-conflict',
    revised: 'border-revised bg-slate-100 text-revised',
  }[tone];
  return <span className={`grid size-[18px] place-items-center rounded-full border [&>svg]:size-3 ${styles}`}>{children}</span>;
}

function rowNotes(row: ChartRow, view: FinancialView): string[] {
  const notes: string[] = [];
  if (row.status === 'missing') notes.push('No accounts found');
  if (row.isPartial) notes.push('Part year');
  if (row.revisions.length && row.filing) notes.push(`Revised ${formatDate(row.filing.filed)}`);
  if (row.status === 'corrected') notes.push(view === 'corrected' ? 'Unit corrected (filed in lakhs)' : 'As filed: likely unit error');
  return notes;
}

function DataTable({ rows, view, id }: { rows: ChartRow[]; view: FinancialView; id: string }) {
  return (
    <div id={id} className="mt-4 overflow-hidden rounded-lg border border-slate-200">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Revenue and profit by financial year</caption>
        <thead className="bg-slate-50 text-xs text-slate-500">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">Year</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Revenue</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Profit</th>
            <th scope="col" className="px-3 py-2 font-medium">Notes</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 tabular-nums">
          {rows.map((r) => (
            <tr key={r.fy}>
              <th scope="row" className="px-3 py-2 font-medium whitespace-nowrap text-slate-900">
                <span className="sm:hidden">{r.shortLabel}</span>
                <span className="hidden sm:inline">{r.label}</span>
              </th>
              <td className="px-3 py-2 text-right whitespace-nowrap">{r.revenue !== null ? formatINR(r.revenue) : '—'}</td>
              <td className={`px-3 py-2 text-right whitespace-nowrap ${r.profit !== null && r.profit < 0 ? 'text-rose-700' : ''}`}>
                {r.profit !== null ? formatINR(r.profit) : '—'}
              </td>
              <td className="px-3 py-2 text-xs text-slate-500">{rowNotes(r, view).join(' · ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Section ─────────────────────────────────────────────────────────────────

interface FinancialsChartProps {
  story: CompanyStory;
  view: FinancialView;
  onViewChange: (view: FinancialView) => void;
}

export function FinancialsChart({ story, view, onViewChange }: FinancialsChartProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const hatchId = `hatch-${uid}`;
  const [showTable, setShowTable] = useState(false);

  const rows = useMemo(() => buildChartRows(story, view), [story, view]);
  const axes = useMemo(() => buildAxes(story.chartSeries), [story.chartSeries]);

  const corrected = rows.filter((r) => r.status === 'corrected');
  const hasData = rows.some((r) => r.revenueInr !== null);
  const has = {
    missing: rows.some((r) => r.status === 'missing'),
    revised: rows.some((r) => r.revisions.length > 0),
    partial: rows.some((r) => r.isPartial && r.status !== 'missing'),
    loss: rows.some((r) => (r.profit ?? 0) < 0),
  };
  const correctedLabels = corrected.map((r) => r.label).join(', ');

  return (
    <section aria-labelledby="chart-heading" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 id="chart-heading" className="text-lg font-semibold tracking-tight text-slate-900">
            Revenue and profit
          </h2>
          <p className="mt-1 text-sm text-slate-500">Each financial year runs April to March. Hover or tap a year for details.</p>
        </div>
        {corrected.length > 0 && (
          <div className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 sm:max-w-[16rem]">
            <Switch
              checked={view === 'asFiled'}
              onChange={(on) => onViewChange(on ? 'asFiled' : 'corrected')}
              label="Show as filed"
              description={`${correctedLabels} exactly as written in the filing`}
            />
          </div>
        )}
      </div>

      {view === 'asFiled' && corrected.length > 0 && (
        <p role="status" className="mt-4 flex gap-2 rounded-lg bg-conflict-soft px-3 py-2.5 text-sm text-rose-900">
          <AlertIcon className="mt-0.5 size-4 shrink-0 text-conflict" />
          <span>
            Showing {correctedLabels} exactly as filed
            {corrected[0] && corrected[0].revenueAsFiledInr !== null && (
              <>
                : revenue {formatINR(corrected[0].revenueAsFiledInr)}
                {corrected[0].profitAsFiledInr !== null && <> and profit {formatINR(corrected[0].profitAsFiledInr)}</>}
              </>
            )}
            . The scale hasn't changed, so you can see the collapse this would imply. That's why we treat it as a unit error.
          </span>
        </p>
      )}

      {!hasData ? (
        <div className="mt-6 grid place-items-center rounded-xl border border-dashed border-slate-300 px-6 py-14 text-center">
          <GapIcon className="size-6 text-slate-400" />
          <p className="mt-2 font-medium text-slate-700">No financial statements to chart yet</p>
          <p className="mt-1 max-w-sm text-sm text-slate-500">
            Once accounts appear in the data, revenue and profit for each year will show here.
          </p>
        </div>
      ) : (
        <>
          <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600">
            <LegendItem swatch={<span className="size-3 rounded-sm bg-revenue" />}>Revenue</LegendItem>
            <LegendItem swatch={<span className="size-3 rounded-sm bg-profit" />}>Profit</LegendItem>
            {has.loss && <LegendItem swatch={<span className="size-3 rounded-sm bg-loss" />}>Loss</LegendItem>}
            {has.partial && <LegendItem swatch={<span className="size-3 rounded-sm bg-revenue/50" />}>Part year</LegendItem>}
            {has.missing && (
              <LegendItem
                swatch={
                  <svg className="size-3.5 rounded-sm border border-dashed border-slate-300" aria-hidden="true">
                    <rect width="100%" height="100%" fill={`url(#${hatchId})`} />
                  </svg>
                }
              >
                No accounts found
              </LegendItem>
            )}
            {has.revised && (
              <LegendItem swatch={<MarkerSwatch tone="revised"><RevisedIcon /></MarkerSwatch>}>Revised filing</LegendItem>
            )}
            {corrected.length > 0 &&
              (view === 'corrected' ? (
                <LegendItem swatch={<MarkerSwatch tone="adjusted"><PencilIcon /></MarkerSwatch>}>Unit corrected</LegendItem>
              ) : (
                <LegendItem swatch={<MarkerSwatch tone="conflict"><AlertIcon /></MarkerSwatch>}>As filed (likely error)</LegendItem>
              ))}
          </ul>

          {/* Shared hatch pattern for gaps, referenced by id from both panels and the legend. */}
          <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
            <defs>
              <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="6" height="6" fill="#f8fafc" />
                <line x1="0" y1="0" x2="0" y2="6" stroke={C.hatch} strokeWidth="2" />
              </pattern>
            </defs>
          </svg>

          <figure
            className="mt-4 min-w-0 overflow-x-clip"
            aria-label={`Bar charts of revenue and profit for each financial year. ${story.summary.sentence} Use "View as table" for exact figures.`}
          >
            <p className="flex items-baseline justify-between text-xs font-medium text-slate-500">
              <span>Revenue</span>
              <span className="text-slate-400">{unitWord[axes.revenue.unit]}</span>
            </p>
            <Panel rows={rows} axis={axes.revenue} dataKey="revenue" height={250} hatchId={hatchId} view={view} showTooltip />
            <p className="mt-3 flex items-baseline justify-between text-xs font-medium text-slate-500">
              <span>Profit and loss</span>
              <span className="text-slate-400">{unitWord[axes.profit.unit]}</span>
            </p>
            <Panel rows={rows} axis={axes.profit} dataKey="profit" height={170} hatchId={hatchId} view={view} showTooltip={false} />
          </figure>

          <button
            type="button"
            onClick={() => setShowTable((s) => !s)}
            aria-expanded={showTable}
            aria-controls={`table-${uid}`}
            className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-md text-sm font-medium text-blue-700 hover:underline"
          >
            <TableIcon className="size-4" />
            {showTable ? 'Hide table' : 'View as table'}
          </button>
          {showTable && <DataTable rows={rows} view={view} id={`table-${uid}`} />}
        </>
      )}
    </section>
  );
}
