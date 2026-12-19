import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import { CircleAlert, CircleCheck, CircleDashed, CircleMinus, Info, TriangleAlert } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useFinanceData, useBudgetStatuses } from '@/hooks/useFinance';
import { useRecurring } from '@/hooks/queries';
import { usePeriod } from '@/contexts/PeriodContext';
import {
  budgetRisks, categoryChanges, detectRecurring, detectUnusualTransactions, financialHealth, forecastMonth, generateInsights, monthComparisons, spendingByWeekday, weekdayVsWeekend,
  type Comparison, type IndicatorStatus,
} from '@/lib/finance/analytics';
import { withoutNestedBudgets } from '@/lib/finance/budgets';
import { addMonths, dayName, formatDate, formatMonth, monthRange, samePeriodPreviousMonth, startOfMonth } from '@/lib/finance/dates';
import { buildCategoryIndex } from '@/lib/finance/ledger';
import { formatPaise, formatPercent } from '@/lib/finance/money';
import { monthlyEquivalentPaise, unscheduledPatterns } from '@/lib/finance/recurring';
import { Money } from '@/components/common/Money';
import { useChartColors } from '@/components/charts/chartTheme';
import { InsightList } from './OverviewPage';
import { Badge, Card, CardBody, CardHeader, ErrorState, Skeleton } from '@/components/ui/primitives';
import { cn } from '@/utils/cn';

function ChangeCell({ c }: { c: Comparison | null }) {
  if (!c) return <span className="text-fg-subtle">Needs more history</span>;
  const up = c.change_paise > 0;
  return (
    <span className={cn('num', c.change_paise === 0 ? 'text-fg-muted' : up ? 'text-danger' : 'text-positive')}>
      {formatPaise(c.change_paise, { signed: true })} <span className="text-[12px]">({formatPercent(c.change_percent, { signed: true })})</span>
    </span>
  );
}

const STATUS: Record<IndicatorStatus, { icon: typeof CircleCheck; cls: string; label: string }> = {
  good: { icon: CircleCheck, cls: 'text-positive', label: 'Good' },
  fair: { icon: CircleMinus, cls: 'text-warning', label: 'Fair' },
  attention: { icon: TriangleAlert, cls: 'text-danger', label: 'Needs attention' },
  na: { icon: CircleDashed, cls: 'text-fg-subtle', label: 'Not enough data' },
};

export default function InsightsPage() {
  const data = useFinanceData();
  const { month, today, isCurrentMonth } = usePeriod();
  const statuses = useBudgetStatuses(month, data);
  const rec = useRecurring();
  const nav = useNavigate();
  const c = useChartColors();
  const idx = useMemo(() => buildCategoryIndex(data.categories), [data.categories]);
  const asOf = isCurrentMonth ? today : monthRange(month).to;
  const curRange = { from: month, to: asOf < monthRange(month).to ? asOf : monthRange(month).to };

  const a = useMemo(() => {
    const txs = data.transactions;
    const cmp = monthComparisons(txs, month, asOf);
    const prev = isCurrentMonth ? samePeriodPreviousMonth(curRange) : monthRange(addMonths(month, -1));
    const changes = categoryChanges(txs, data.categories, curRange, prev);
    const weekday = spendingByWeekday(txs, curRange);
    const ww = weekdayVsWeekend(txs, curRange);
    const unusual = detectUnusualTransactions(txs, monthRange(month), data.categories);
    const forecast = forecastMonth(txs, month, asOf);
    const risks = budgetRisks(withoutNestedBudgets(statuses, data.categories), txs, data.categories, month, asOf);
    const schedules = (rec.data ?? []).filter((r) => r.is_active && r.transaction_type === 'expense');
    const recurringDetected = unscheduledPatterns(detectRecurring(txs, asOf).filter((d) => d.transaction_type === 'expense'), schedules);
    const recurringMonthly =
      schedules.reduce((s, r) => s + monthlyEquivalentPaise(r), 0) + recurringDetected.filter((d) => d.cadence === 'monthly').reduce((s, d) => s + d.typical_amount_paise, 0);
    // Compare a full month of recurring costs with a full month of spending (projected if in progress)
    const health = financialHealth(txs, data.categories, statuses, month, recurringMonthly, forecast.projected_expenses_paise);
    const insights = generateInsights({ transactions: txs, categories: data.categories, budgetStatuses: statuses, monthDate: month, today });
    // Consistent overspending: categories over budget in each of the last 3 months
    const consistent = data.categories.filter((cat) => {
      const months = [0, 1, 2].map((i) => startOfMonth(addMonths(month, -i)));
      return months.every((m) => data.budgets.some((b) => b.category_id === cat.id && b.period_start === m)) &&
        months.every((m) => {
          const b = data.budgets.find((x) => x.category_id === cat.id && x.period_start === m)!;
          const ids = idx.descendantsOf(cat.id);
          const spent = txs.filter((t) => t.category_id && ids.has(t.category_id) && t.transaction_date >= b.period_start && t.transaction_date <= b.period_end).reduce((s, t) => s + (t.transaction_type === 'expense' ? t.amount_paise : t.transaction_type === 'refund' ? -t.amount_paise : 0), 0);
          return spent > b.limit_paise;
        });
    });
    return { cmp, changes, weekday, ww, unusual, forecast, risks, health, insights, recurringDetected, recurringMonthly, consistent };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.transactions, data.categories, data.budgets, statuses, month, asOf, isCurrentMonth, rec.data, today, idx]);

  if (data.error) return <ErrorState error={data.error} />;
  if (data.loading) return <Skeleton className="h-[600px]" />;

  const increases = a.changes.filter((x) => x.change_paise > 0).slice(0, 5);
  const decreases = a.changes.filter((x) => x.change_paise < 0).slice(0, 5);
  const weekdayRows = a.weekday.map((w) => ({ ...w, label: dayName(w.day) }));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">Insights</h1>
        <p className="text-[13px] text-fg-muted">Rule-based analysis of your own transactions for {formatMonth(month)}. Nothing leaves your account and nothing is estimated without saying so.</p>
      </div>

      <Card>
        <CardHeader title="What stands out" />
        <CardBody>
          <InsightList insights={a.insights} />
        </CardBody>
      </Card>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader title="Monthly comparisons" description={`Expenses ${formatDate(a.cmp.range.from, 'dd MMM')} – ${formatDate(a.cmp.range.to, 'dd MMM')}: ${formatPaise(a.cmp.current)}`} />
          <CardBody>
            <table className="w-full text-[13.5px]">
              <tbody className="divide-y divide-border">
                {[
                  ['vs same point last month', a.cmp.vsSamePointLastMonth, 'Equivalent number of days — the fairest mid-month comparison'],
                  ['vs all of last month', a.cmp.vsLastMonth, ''],
                  ['vs 3-month average', a.cmp.vs3MonthAvg, isCurrentMonth ? 'Full-month averages — expect this to rise as the month goes on' : ''],
                  ['vs 6-month average', a.cmp.vs6MonthAvg, ''],
                ].map(([label, cmp, note]) => (
                  <tr key={label as string}>
                    <td className="py-2.5 pr-3">
                      <span className="block">{label as string}</span>
                      {note && <span className="block text-[11.5px] text-fg-subtle">{note as string}</span>}
                    </td>
                    <td className="py-2.5 text-right text-fg-muted">{cmp ? <Money paise={(cmp as Comparison).previous_paise} /> : ''}</td>
                    <td className="py-2.5 pl-3 text-right">
                      <ChangeCell c={cmp as Comparison | null} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={isCurrentMonth ? 'Month-end forecast' : 'Month result'} description={a.forecast.method} />
          <CardBody className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-surface-2/60 p-3">
                <p className="text-[12px] text-fg-muted">{isCurrentMonth ? 'Expected expenses' : 'Expenses'}</p>
                <p className="mt-1 text-[20px] font-semibold"><Money paise={a.forecast.projected_expenses_paise} /></p>
                <p className="text-[12px] text-fg-subtle"><Money paise={a.forecast.spent_so_far_paise} /> so far · day {a.forecast.elapsed_days}/{a.forecast.total_days}</p>
              </div>
              <div className="rounded-xl bg-surface-2/60 p-3">
                <p className="text-[12px] text-fg-muted">{isCurrentMonth ? 'Estimated savings' : 'Savings'}</p>
                <p className="mt-1 text-[20px] font-semibold"><Money paise={a.forecast.projected_savings_paise} tone={a.forecast.projected_savings_paise < 0 ? 'negative' : undefined} /></p>
                <p className="text-[12px] text-fg-subtle">on <Money paise={a.forecast.expected_income_paise} /> expected income</p>
              </div>
            </div>
            {a.risks.length > 0 ? (
              <div>
                <p className="mb-1.5 text-[13px] font-medium">Budgets that may run out before month-end</p>
                {a.risks.slice(0, 5).map((r) => (
                  <div key={r.status.budget.id} className="flex justify-between py-1 text-[13px]">
                    <span>{r.status.category?.name}</span>
                    <span className="text-warning">
                      ~<Money paise={r.projected_paise} /> of <Money paise={r.status.effective_limit_paise} />
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              statuses.length > 0 && isCurrentMonth && <p className="text-[13px] text-positive">At the current pace, no on-track budget is expected to run out.</p>
            )}
            <p className="flex gap-1.5 text-[11.5px] text-fg-subtle"><Info className="mt-px size-3.5 shrink-0" />Forecasts are estimates from your history and this month's pace — not guarantees.</p>
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader title="Biggest increases" description={isCurrentMonth ? 'vs the same point last month' : 'vs last month'} />
          <CardBody className="space-y-1">
            {increases.length ? increases.map((x) => (
              <button key={x.category_id ?? 'u'} onClick={() => x.category_id && nav(`/transactions?category=${x.category_id}`)} className="flex w-full justify-between rounded-lg px-2 py-1.5 text-left text-[13.5px] hover:bg-surface-2">
                <span>{x.name}</span>
                <span className="num text-danger">{formatPaise(x.change_paise, { signed: true })} <span className="text-[12px] text-fg-muted">({formatPercent(x.change_percent, { signed: true })})</span></span>
              </button>
            )) : <p className="py-3 text-[13px] text-fg-muted">No categories increased.</p>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Biggest decreases" description={isCurrentMonth ? 'vs the same point last month' : 'vs last month'} />
          <CardBody className="space-y-1">
            {decreases.length ? decreases.map((x) => (
              <button key={x.category_id ?? 'u'} onClick={() => x.category_id && nav(`/transactions?category=${x.category_id}`)} className="flex w-full justify-between rounded-lg px-2 py-1.5 text-left text-[13.5px] hover:bg-surface-2">
                <span>{x.name}</span>
                <span className="num text-positive">{formatPaise(x.change_paise, { signed: true })} <span className="text-[12px] text-fg-muted">({formatPercent(x.change_percent, { signed: true })})</span></span>
              </button>
            )) : <p className="py-3 text-[13px] text-fg-muted">No categories decreased.</p>}
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-3 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Which days you spend more" description="Average spending per calendar day" />
          <CardBody>
            <div style={{ height: 200 }} role="img" aria-label="Average spending by day of week">
              <ResponsiveContainer>
                <BarChart data={weekdayRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} />
                  <YAxis tickFormatter={(v) => formatPaise(v, { compact: true, decimals: 'never' })} tickLine={false} axisLine={false} width={52} />
                  <Tooltip cursor={{ fill: c.grid, opacity: 0.6 }} formatter={(v) => [formatPaise(Number(v)), 'avg per day']} contentStyle={{ background: c.surface, border: `1px solid ${c.grid}`, borderRadius: 12, fontSize: 12.5 }} />
                  <Bar dataKey="avg_paise" fill={c.series2} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 text-[13px]">
              <div className="rounded-xl bg-surface-2/60 p-3">
                <p className="text-fg-muted">Weekdays</p>
                <p className="font-semibold"><Money paise={a.ww.weekday_avg_paise} /> / day</p>
                <p className="text-[12px] text-fg-subtle"><Money paise={a.ww.weekday_total_paise} /> over {a.ww.weekday_days} days</p>
              </div>
              <div className="rounded-xl bg-surface-2/60 p-3">
                <p className="text-fg-muted">Weekends</p>
                <p className="font-semibold"><Money paise={a.ww.weekend_avg_paise} /> / day</p>
                <p className="text-[12px] text-fg-subtle"><Money paise={a.ww.weekend_total_paise} /> over {a.ww.weekend_days} days</p>
              </div>
            </div>
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Unusual transactions" description="Much larger than your usual spend in that category" />
          <CardBody className="space-y-3">
            {a.unusual.length ? a.unusual.slice(0, 5).map((u) => (
              <div key={u.transaction.id} className="rounded-xl border border-warning/30 bg-warning-soft/50 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[13.5px] font-medium">{u.transaction.description || u.transaction.merchant || idx.pathOf(u.transaction.category_id)}</span>
                  <Money paise={u.transaction.amount_paise} className="font-semibold" />
                </div>
                <p className="mt-1 text-[12.5px] text-fg-muted">{u.reason}</p>
                <p className="mt-1 text-[11.5px] text-fg-subtle">{formatDate(u.transaction.transaction_date)} · flagged for review, not a judgement</p>
              </div>
            )) : <p className="py-3 text-[13px] text-fg-muted">Nothing unusual this month. (A category needs at least 5 earlier transactions before anything is flagged.)</p>}
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader title="Financial health" description="Transparent indicators — no opaque score. Thresholds are shown for each." />
          <CardBody className="divide-y divide-border">
            {a.health.map((h) => {
              const s = STATUS[h.status];
              return (
                <div key={h.key} className="flex items-start gap-3 py-2.5">
                  <s.icon className={cn('mt-0.5 size-4 shrink-0', s.cls)} aria-label={s.label} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-[13.5px] font-medium">{h.label}</span>
                      <span className="num text-[13.5px]">{h.value}</span>
                    </div>
                    <p className="text-[12px] text-fg-subtle">{h.explanation}</p>
                  </div>
                </div>
              );
            })}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Recurring & discipline" />
          <CardBody className="space-y-3 text-[13.5px]">
            <div className="flex justify-between rounded-xl bg-surface-2/60 p-3">
              <span>Recurring costs (monthly equivalent)</span>
              <Money paise={a.recurringMonthly} className="font-semibold" />
            </div>
            {a.recurringDetected.length > 0 && (
              <p className="text-fg-muted">
                {a.recurringDetected.length} unscheduled recurring expense{a.recurringDetected.length > 1 ? 's' : ''} detected (e.g. {a.recurringDetected.slice(0, 3).map((r) => r.label).join(', ')}).{' '}
                <Link to="/budgets?tab=recurring" className="font-medium text-fg underline-offset-2 hover:underline">Review</Link>
              </p>
            )}
            {a.consistent.length > 0 ? (
              <div className="flex gap-2 rounded-xl bg-danger-soft/60 p-3 text-danger">
                <CircleAlert className="mt-0.5 size-4 shrink-0" />
                <span>Over budget three months running: {a.consistent.map((x) => x.name).join(', ')}. Consider a more realistic limit or a firmer plan.</span>
              </div>
            ) : (
              statuses.length > 0 && <p className="text-fg-muted">No category has been over budget for three months in a row.</p>
            )}
            <div className="flex flex-wrap gap-1.5">
              {statuses.slice(0, 8).map((s) => (
                <Badge key={s.budget.id} tone={s.state === 'over' ? 'danger' : s.utilisation >= 70 ? 'warning' : 'positive'}>
                  {s.category?.name} {s.utilisation}%
                </Badge>
              ))}
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
