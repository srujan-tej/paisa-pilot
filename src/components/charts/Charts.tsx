/** Reusable charts. Thin marks, one axis, recessive grid, hover tooltips; every value also appears in a table or list elsewhere. */
import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from 'recharts';
import type { ISODate, UUID } from '@/types/domain';
import { formatPaise } from '@/lib/finance/money';
import { formatMonth, formatShortDay, parseISODate } from '@/lib/finance/dates';
import type { DailyPoint, MonthlyPoint, WeeklyPoint, CategorySlice } from '@/lib/finance/analytics';
import type { BudgetStatus } from '@/lib/finance/budgets';
import { useChartColors } from './chartTheme';
import { CategoryIcon } from '@/components/common/CategoryIcon';
import { cn } from '@/utils/cn';

const axisMoney = (v: number) => formatPaise(v, { compact: true, decimals: 'never' });

interface Row {
  key: string;
  color: string;
  label: string;
  value: number;
  dashed?: boolean;
}

function TipBox({ title, rows, footer }: { title: ReactNode; rows: Row[]; footer?: ReactNode }) {
  return (
    <div className="min-w-40 rounded-xl border border-border bg-surface px-3 py-2 text-[12.5px] shadow-pop">
      <p className="mb-1 text-fg-muted">{title}</p>
      {rows.map((r) => (
        <div key={r.key} className="flex items-center gap-2 py-0.5">
          <span className="inline-block h-0.5 w-3 shrink-0 rounded" style={{ background: r.dashed ? 'transparent' : r.color, borderTop: r.dashed ? `2px dashed ${r.color}` : undefined }} />
          <span className="num font-semibold text-fg">{formatPaise(r.value)}</span>
          <span className="text-fg-muted">{r.label}</span>
        </div>
      ))}
      {footer && <p className="mt-1 text-[11.5px] text-fg-subtle">{footer}</p>}
    </div>
  );
}

function ChartFrame({ height = 220, children, label }: { height?: number; children: ReactNode; label: string }) {
  return (
    <div style={{ height }} role="img" aria-label={label} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        {children as React.ReactElement}
      </ResponsiveContainer>
    </div>
  );
}

/** Daily spending bars, or cumulative spending vs. an even budget pace (same axis). */
export function DailySpendChart({ data, budgetTotal, mode, today }: { data: DailyPoint[]; budgetTotal?: number; mode: 'daily' | 'cumulative'; today?: ISODate }) {
  const c = useChartColors();
  const n = data.length;
  const rows = data.map((d, i) => ({
    ...d,
    label: formatShortDay(d.date),
    pace: budgetTotal ? Math.round((budgetTotal * (i + 1)) / n) : undefined,
    // Don't draw the actual line into the future
    cumulative: today && d.date > today ? null : d.cumulative_paise,
  }));
  if (mode === 'cumulative') {
    return (
      <ChartFrame label="Cumulative spending this period">
        <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} strokeDasharray="0" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
          <YAxis tickFormatter={axisMoney} tickLine={false} axisLine={false} width={52} />
          <Tooltip
            cursor={{ stroke: c.ink2, strokeWidth: 1 }}
            content={({ active, payload }: TooltipProps<number, string>) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as (typeof rows)[number];
              const r: Row[] = p.cumulative === null ? [] : [{ key: 'c', color: c.series2, label: budgetTotal ? 'budgeted spending so far' : 'spent so far', value: p.cumulative_paise }];
              if (p.pace !== undefined) r.push({ key: 'p', color: c.pace, label: 'even budget pace', value: p.pace, dashed: true });
              return <TipBox title={formatShortDay(p.date)} rows={r} footer={p.cumulative === null ? 'Upcoming' : `${formatPaise(p.expenses_paise)} on this day`} />;
            }}
          />
          {budgetTotal ? <Line dataKey="pace" stroke={c.pace} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} /> : null}
          <Line dataKey="cumulative" connectNulls={false} stroke={c.series2} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: c.surface }} isAnimationActive={false} />
        </ComposedChart>
      </ChartFrame>
    );
  }
  return (
    <ChartFrame label="Daily spending this period">
      <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap={2}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
        <YAxis tickFormatter={axisMoney} tickLine={false} axisLine={false} width={52} />
        <Tooltip
          cursor={{ fill: c.grid, opacity: 0.6 }}
          content={({ active, payload }: TooltipProps<number, string>) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as (typeof rows)[number];
            return <TipBox title={formatShortDay(p.date)} rows={[{ key: 'e', color: c.series2, label: 'spent', value: p.expenses_paise }]} />;
          }}
        />
        <Bar dataKey="expenses_paise" fill={c.series2} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
      </BarChart>
    </ChartFrame>
  );
}

export function WeeklyChart({ data }: { data: WeeklyPoint[] }) {
  const c = useChartColors();
  const rows = data.map((w) => ({ ...w, label: `${w.label}`, avg: w.days ? Math.round(w.expenses_paise / w.days) : 0 }));
  return (
    <ChartFrame label="Spending by week" height={200}>
      <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} />
        <YAxis tickFormatter={axisMoney} tickLine={false} axisLine={false} width={52} />
        <Tooltip
          cursor={{ fill: c.grid, opacity: 0.6 }}
          content={({ active, payload }: TooltipProps<number, string>) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as (typeof rows)[number];
            return <TipBox title={`${p.label} · from ${formatShortDay(p.week_start)}`} rows={[{ key: 'e', color: c.series2, label: 'spent', value: p.expenses_paise }]} footer={`${formatPaise(p.avg)}/day over ${p.days} day${p.days > 1 ? 's' : ''}`} />;
          }}
        />
        <Bar dataKey="expenses_paise" fill={c.series2} radius={[4, 4, 0, 0]} maxBarSize={40} isAnimationActive={false} />
      </BarChart>
    </ChartFrame>
  );
}

/** Income vs expenses per month — grouped bars, one axis, legend above. */
export function IncomeExpenseChart({ data, highlight, height = 240 }: { data: MonthlyPoint[]; highlight?: string; height?: number }) {
  const c = useChartColors();
  const rows = data.map((m) => ({ ...m, label: formatMonth(m.start, false).split(' ')[0] }));
  return (
    <div>
      <div className="mb-2 flex items-center gap-4 text-[12px] text-fg-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: c.series1 }} /> Income
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: c.series2 }} /> Expenses
        </span>
      </div>
      <ChartFrame label="Income versus expenses by month" height={height}>
        <BarChart data={rows} margin={{ top: 4, right: 8, left: 0, bottom: 0 }} barGap={2}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} />
          <YAxis tickFormatter={axisMoney} tickLine={false} axisLine={false} width={52} />
          <Tooltip
            cursor={{ fill: c.grid, opacity: 0.6 }}
            content={({ active, payload }: TooltipProps<number, string>) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as (typeof rows)[number];
              return (
                <TipBox
                  title={formatMonth(p.start)}
                  rows={[
                    { key: 'i', color: c.series1, label: 'income', value: p.income_paise },
                    { key: 'e', color: c.series2, label: 'expenses', value: p.expenses_paise },
                  ]}
                  footer={`Net ${formatPaise(p.net_paise, { signed: true })}${p.savings_rate !== null ? ` · ${p.savings_rate}% saved` : ''}`}
                />
              );
            }}
          />
          <Bar dataKey="income_paise" fill={c.series1} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false}>
            {rows.map((r) => (
              <Cell key={r.month} fillOpacity={highlight && r.month !== highlight ? 0.45 : 1} />
            ))}
          </Bar>
          <Bar dataKey="expenses_paise" fill={c.series2} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false}>
            {rows.map((r) => (
              <Cell key={r.month} fillOpacity={highlight && r.month !== highlight ? 0.45 : 1} />
            ))}
          </Bar>
        </BarChart>
      </ChartFrame>
    </div>
  );
}

/** Single-series monthly expense trend */
export function MonthlyExpenseTrend({ data, height = 200 }: { data: MonthlyPoint[]; height?: number }) {
  const c = useChartColors();
  const rows = data.map((m) => ({ ...m, label: formatMonth(m.start, false).split(' ')[0] }));
  return (
    <ChartFrame label="Monthly expenses" height={height}>
      <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} />
        <YAxis tickFormatter={axisMoney} tickLine={false} axisLine={false} width={52} />
        <Tooltip
          cursor={{ stroke: c.ink2, strokeWidth: 1 }}
          content={({ active, payload }: TooltipProps<number, string>) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as (typeof rows)[number];
            return <TipBox title={formatMonth(p.start)} rows={[{ key: 'e', color: c.series2, label: 'expenses', value: p.expenses_paise }]} />;
          }}
        />
        <Line dataKey="expenses_paise" stroke={c.series2} strokeWidth={2} dot={{ r: 3, fill: c.series2, strokeWidth: 2, stroke: c.surface }} activeDot={{ r: 5 }} isAnimationActive={false} />
      </ComposedChart>
    </ChartFrame>
  );
}

/** Ranked category list with proportional bars — readable on mobile, every value labelled. Click to drill in. */
export function CategoryBreakdown({ data, onSelect, limit, emptyText = 'No spending in this period.' }: { data: CategorySlice[]; onSelect?: (id: UUID | null) => void; limit?: number; emptyText?: string }) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll || !limit ? data : data.slice(0, limit);
  const max = Math.max(1, ...data.map((d) => d.spent_paise));
  if (!data.length) return <p className="py-6 text-center text-[13px] text-fg-muted">{emptyText}</p>;
  return (
    <div className="space-y-1">
      {visible.map((d) => (
        <button
          key={d.category_id ?? 'none'}
          onClick={() => onSelect?.(d.category_id)}
          className="group flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-surface-2 focus-visible:bg-surface-2"
          title={`${d.name}: ${formatPaise(d.spent_paise)} (${d.share}%) — view transactions`}
        >
          <CategoryIcon icon={d.icon} color={d.color} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[13.5px] font-medium">{d.name}</span>
              <span className="num shrink-0 text-[13.5px] font-semibold">{formatPaise(d.spent_paise, { decimals: 'never' })}</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full rounded-full" style={{ width: `${Math.max(2, (Math.max(0, d.spent_paise) / max) * 100)}%`, background: d.color }} />
              </div>
              <span className="num w-11 shrink-0 text-right text-[11.5px] text-fg-subtle">{d.share}%</span>
            </div>
          </div>
        </button>
      ))}
      {limit && data.length > limit && (
        <button className="w-full rounded-lg py-1.5 text-[12.5px] font-medium text-fg-muted hover:text-fg" onClick={() => setShowAll((s) => !s)}>
          {showAll ? 'Show fewer' : `Show all ${data.length}`}
        </button>
      )}
    </div>
  );
}

export const stateTone = (s: BudgetStatus['state']) => (s === 'over' || s === 'exhausted' ? 'danger' : s === 'warning' || s === 'approaching' ? 'warning' : 'positive') as 'danger' | 'warning' | 'positive';
export const stateLabel: Record<BudgetStatus['state'], string> = { comfortable: 'On track', approaching: 'Approaching', warning: 'Close to limit', exhausted: 'Exhausted', over: 'Over budget' };

/** Budget utilisation bars (status-coloured, with text labels). Bars cap at 100%; numbers don't. */
export function BudgetUtilisationChart({ statuses, onSelect }: { statuses: BudgetStatus[]; onSelect?: (s: BudgetStatus) => void }) {
  const c = useChartColors();
  const color = (s: BudgetStatus) => ({ positive: c.good, warning: c.warning, danger: c.critical })[stateTone(s.state)];
  return (
    <div className="space-y-2.5">
      {statuses.map((s) => (
        <button key={s.budget.id} onClick={() => onSelect?.(s)} className="block w-full text-left" title={`${s.category?.name}: ${s.utilisation}% used`}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-[13px]">
            <span className="truncate font-medium">{s.category?.name ?? 'Unknown'}</span>
            <span className={cn('num shrink-0 font-semibold', s.state === 'over' && 'text-danger')}>{s.utilisation}%</span>
          </div>
          <div className="relative h-2 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full" style={{ width: `${s.bar_percent}%`, background: color(s) }} />
          </div>
        </button>
      ))}
    </div>
  );
}

export function dayLabel(d: ISODate) {
  const { day } = parseISODate(d);
  return String(day);
}
