import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Download, Printer } from 'lucide-react';
import { useFinanceData } from '@/hooks/useFinance';
import { useProfile, useRecurring } from '@/hooks/queries';
import { usePeriod } from '@/contexts/PeriodContext';
import { buildReport } from '@/lib/finance/report';
import { dayName, dayOfWeek, formatDate, formatMonth, formatShortDay, monthRange } from '@/lib/finance/dates';
import { formatPaise, formatPercent } from '@/lib/finance/money';
import { buildCategoryIndex } from '@/lib/finance/ledger';
import { paiseToCsvAmount, toCsv } from '@/lib/finance/csv';
import { transactionsCsv } from '@/services/exporters';
import { downloadText } from '@/utils/download';
import { CategoryBreakdown, IncomeExpenseChart } from '@/components/charts/Charts';
import { BudgetStateBadge } from '@/components/budgets/BudgetRow';
import { AccountSelect, CategorySelect } from '@/components/common/Pickers';
import { Money } from '@/components/common/Money';
import { InsightList } from './OverviewPage';
import { Button, Card, CardBody, CardHeader, ErrorState, Skeleton } from '@/components/ui/primitives';
import { cn } from '@/utils/cn';

function Section({ n, title, children, className }: { n: number; title: string; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn('print-avoid print:border-0 print:shadow-none', className)}>
      <CardHeader title={<span><span className="mr-2 text-fg-subtle">{n}.</span>{title}</span>} />
      <CardBody>{children}</CardBody>
    </Card>
  );
}

function KV({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-surface-2/60 p-3 print:border print:border-border print:bg-transparent">
      <p className="text-[12px] text-fg-muted">{label}</p>
      <p className="mt-0.5 text-[18px] font-semibold tracking-tight">{value}</p>
      {sub && <p className="text-[11.5px] text-fg-subtle">{sub}</p>}
    </div>
  );
}

export default function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const period = usePeriod();
  const data = useFinanceData();
  const rec = useRecurring();
  const profile = useProfile();
  const [categoryId, setCategoryId] = useState<string | null>(params.get('category'));
  const [accountId, setAccountId] = useState<string | null>(params.get('account'));

  // ?month=YYYY-MM deep link (e.g. from the monthly report reminder)
  useEffect(() => {
    const m = params.get('month');
    if (m && /^\d{4}-\d{2}$/.test(m)) {
      period.setMonth(`${m}-01`);
      const next = new URLSearchParams(params);
      next.delete('month');
      setParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const report = useMemo(() => {
    if (data.loading) return null;
    return buildReport({
      range: period.range,
      transactions: data.transactions,
      currentBalances: data.balances,
      categories: data.categories,
      accounts: data.accounts,
      budgets: data.budgets,
      recurring: rec.data ?? [],
      today: period.today,
      categoryId,
      accountId,
    });
  }, [data, period.range, period.today, rec.data, categoryId, accountId]);
  const idx = useMemo(() => buildCategoryIndex(data.categories), [data.categories]);

  if (data.error) return <ErrorState error={data.error} />;
  if (!report) return <Skeleton className="h-[700px]" />;

  const title = period.custom ? `${formatDate(period.range.from)} – ${formatDate(period.range.to)}` : formatMonth(period.month);
  const scope = [categoryId && idx.pathOf(categoryId), accountId && data.accounts.find((a) => a.id === accountId)?.name].filter(Boolean).join(' · ');
  const inProgress = period.today >= period.range.from && period.today <= period.range.to;
  const t = report.totals;

  const exportCsv = () => {
    const lines: string[] = [];
    lines.push(toCsv([
      { metric: 'Period', value: `${period.range.from} to ${period.range.to}` },
      { metric: 'Scope', value: scope || 'All' },
      { metric: 'Income', value: paiseToCsvAmount(t.income_paise) },
      { metric: 'Expenses (net of refunds)', value: paiseToCsvAmount(t.expenses_paise) },
      { metric: 'Refunds', value: paiseToCsvAmount(t.refunds_paise) },
      { metric: 'Net savings', value: paiseToCsvAmount(t.net_savings_paise) },
      { metric: 'Savings rate %', value: t.savings_rate ?? '' },
      { metric: 'Beginning tracked balance (net worth)', value: paiseToCsvAmount(report.balances.beginning_paise) },
      { metric: 'Ending tracked balance (net worth)', value: paiseToCsvAmount(report.balances.ending_paise) },
    ]));
    lines.push('');
    lines.push(toCsv(report.leafBreakdown.map((s) => ({ category: s.name, spent: paiseToCsvAmount(s.spent_paise), share_percent: s.share, transactions: s.count }))));
    lines.push('');
    lines.push(toCsv(report.budgets.statuses.map((s) => ({ budget: s.category?.name ?? '', limit: paiseToCsvAmount(s.effective_limit_paise), spent: paiseToCsvAmount(s.spent_paise), remaining: paiseToCsvAmount(s.remaining_paise), utilisation_percent: s.utilisation, status: s.state }))));
    downloadText(`sailors-mtracker-report-${period.range.from}-to-${period.range.to}.csv`, lines.join('\n'));
  };
  const exportTx = () => {
    const txs = data.transactions.filter((x) => x.transaction_date >= period.range.from && x.transaction_date <= period.range.to && (!accountId || x.account_id === accountId || x.transfer_to_account_id === accountId) && (!categoryId || (x.category_id && idx.descendantsOf(categoryId).has(x.category_id))));
    downloadText(`sailors-mtracker-transactions-${period.range.from}-to-${period.range.to}.csv`, transactionsCsv(txs, data.categories, data.accounts));
  };

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Reports</h1>
          <p className="text-[13px] text-fg-muted">Available any time — reports for the current month show progress so far.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={exportCsv}><Download /> Report CSV</Button>
          <Button size="sm" onClick={exportTx}><Download /> Transactions CSV</Button>
          <Button size="sm" variant="primary" onClick={() => window.print()}><Printer /> Print / PDF</Button>
        </div>
      </div>
      <Card className="no-print grid gap-3 p-3 sm:grid-cols-2">
        <CategorySelect categories={data.categories} value={categoryId} onChange={setCategoryId} allowNone noneLabel="All categories" includeArchived />
        <AccountSelect accounts={data.accounts} value={accountId} onChange={setAccountId} allowAll />
      </Card>

      <div className="space-y-1">
        <h2 className="text-[20px] font-semibold tracking-tight">{title} report</h2>
        <p className="text-[13px] text-fg-muted">
          {scope ? `${scope} · ` : ''}
          {inProgress ? `In progress — data up to ${formatDate(period.today)}` : 'Complete period'}
          <span className="print-only"> · Generated by Sailors Mtracker on {formatDate(period.today)}{profile.data?.full_name ? ` for ${profile.data.full_name}` : ''}</span>
        </p>
      </div>

      <Section n={1} title="Financial overview">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <KV label="Total income" value={<Money paise={t.income_paise} />} />
          <KV label="Total expenses" value={<Money paise={t.expenses_paise} />} sub={t.refunds_paise ? <>after <Money paise={t.refunds_paise} /> refunds</> : undefined} />
          <KV label="Net savings" value={<Money paise={t.net_savings_paise} tone={t.net_savings_paise < 0 ? 'negative' : undefined} />} sub={`Savings rate ${formatPercent(t.savings_rate)}`} />
          <KV label="Beginning balance" value={<Money paise={report.balances.beginning_paise} />} sub="Tracked accounts, net of card dues" />
          <KV label="Ending balance" value={<Money paise={report.balances.ending_paise} />} sub={<>Change <Money paise={report.balances.change_paise} signed /></>} />
          <KV label="Transactions" value={t.transaction_count.toLocaleString('en-IN')} sub={t.transfers_paise ? <><Money paise={t.transfers_paise} /> moved between accounts (not counted)</> : undefined} />
        </div>
      </Section>

      <Section n={2} title="Category breakdown">
        <div className="grid gap-6 lg:grid-cols-2">
          <CategoryBreakdown data={report.breakdown} />
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="text-left text-[12px] text-fg-muted">
                <tr><th className="py-1.5">Category</th><th className="text-right">Spent</th><th className="text-right">Share</th><th className="text-right">Budget</th><th className="text-right">Remaining</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {report.breakdown.map((b) => (
                  <tr key={b.category_id ?? 'u'}>
                    <td className="py-1.5">{b.name}</td>
                    <td className="num text-right">{formatPaise(b.spent_paise, { decimals: 'never' })}</td>
                    <td className="num text-right text-fg-muted">{b.share}%</td>
                    <td className="num text-right text-fg-muted">{b.budget ? formatPaise(b.budget.effective_limit_paise, { decimals: 'never' }) : '—'}</td>
                    <td className={cn('num text-right', b.budget && b.budget.remaining_paise < 0 && 'text-danger')}>{b.budget ? (b.budget.remaining_paise < 0 ? `${formatPaise(-b.budget.remaining_paise, { decimals: 'never' })} over` : formatPaise(b.budget.remaining_paise, { decimals: 'never' })) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Section>

      <Section n={3} title="Spending patterns">
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          <div>
            <p className="mb-1.5 text-[13px] font-medium">Highest spending days</p>
            {report.patterns.topDays.map((d) => (
              <div key={d.date} className="flex justify-between py-0.5 text-[13px]"><span>{formatShortDay(d.date)} ({dayName(dayOfWeek(d.date))})</span><Money paise={d.expenses_paise} /></div>
            ))}
          </div>
          <div>
            <p className="mb-1.5 text-[13px] font-medium">Highest spending weeks</p>
            {report.patterns.weeks.slice(0, 5).map((w) => (
              <div key={w.week_start} className="flex justify-between py-0.5 text-[13px]"><span>Week of {formatShortDay(w.week_start)}</span><Money paise={w.expenses_paise} /></div>
            ))}
            <p className="mt-3 mb-1.5 text-[13px] font-medium">Weekday vs weekend</p>
            <div className="flex justify-between text-[13px]"><span>Weekday avg / day</span><Money paise={report.patterns.weekdayWeekend.weekday_avg_paise} /></div>
            <div className="flex justify-between text-[13px]"><span>Weekend avg / day</span><Money paise={report.patterns.weekdayWeekend.weekend_avg_paise} /></div>
          </div>
          <div>
            <p className="mb-1.5 text-[13px] font-medium">Most frequent categories</p>
            {report.patterns.mostFrequent.map((m) => (
              <div key={m.category_id ?? 'u'} className="flex justify-between py-0.5 text-[13px]"><span>{m.name}</span><span className="text-fg-muted">{m.count}×</span></div>
            ))}
          </div>
          <div className="md:col-span-2">
            <p className="mb-1.5 text-[13px] font-medium">Largest expenses</p>
            {report.patterns.largest.map((x) => (
              <div key={x.id} className="flex justify-between gap-3 py-0.5 text-[13px]">
                <span className="truncate">{formatShortDay(x.transaction_date)} · {x.description || x.merchant || idx.pathOf(x.category_id)}</span>
                <Money paise={x.amount_paise} className="shrink-0" />
              </div>
            ))}
          </div>
          <div>
            <p className="mb-1.5 text-[13px] font-medium">Recurring expenses</p>
            <p className="text-[13px] text-fg-muted">
              ≈ <Money paise={report.patterns.recurring.monthly_paise} className="font-medium text-fg" /> per month from {report.patterns.recurring.scheduled.length} schedule{report.patterns.recurring.scheduled.length === 1 ? '' : 's'} and {report.patterns.recurring.detected.length} detected pattern{report.patterns.recurring.detected.length === 1 ? '' : 's'}.
            </p>
          </div>
        </div>
      </Section>

      <Section n={4} title="Monthly comparisons" className="print-break">
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-2 text-[13.5px]">
            <div className="flex justify-between"><span>Expenses vs {report.comparisons.label}</span><span className="num">{formatPaise(report.comparisons.previous.previous_paise)} → {formatPaise(report.comparisons.previous.current_paise)} <span className={report.comparisons.previous.change_paise > 0 ? 'text-danger' : 'text-positive'}>({formatPercent(report.comparisons.previous.change_percent, { signed: true })})</span></span></div>
            <div className="flex justify-between"><span>Income vs {report.comparisons.label}</span><span className="num">{formatPaise(report.comparisons.previousIncome.previous_paise)} → {formatPaise(report.comparisons.previousIncome.current_paise)}</span></div>
            <div className="flex justify-between"><span>Expenses vs 3-month average</span><span className="num">{report.comparisons.avg3 ? <>{formatPaise(report.comparisons.avg3.previous_paise)} avg · {formatPercent(report.comparisons.avg3.change_percent, { signed: true })}</> : 'Needs 3 months of history'}</span></div>
            {inProgress && <p className="text-[12px] text-fg-subtle">This period is in progress, so changes compare the same number of days last month.</p>}
            <div className="grid grid-cols-2 gap-4 pt-2">
              <div>
                <p className="mb-1 text-[13px] font-medium">Biggest increases</p>
                {report.comparisons.increases.map((c) => <div key={c.name} className="flex justify-between text-[12.5px]"><span>{c.name}</span><span className="num text-danger">{formatPaise(c.change_paise, { signed: true, decimals: 'never' })}</span></div>)}
              </div>
              <div>
                <p className="mb-1 text-[13px] font-medium">Biggest decreases</p>
                {report.comparisons.decreases.map((c) => <div key={c.name} className="flex justify-between text-[12.5px]"><span>{c.name}</span><span className="num text-positive">{formatPaise(c.change_paise, { signed: true, decimals: 'never' })}</span></div>)}
              </div>
            </div>
          </div>
          <div>
            <p className="mb-1 text-[13px] font-medium">Six-month trend</p>
            <IncomeExpenseChart data={report.comparisons.sixMonth} highlight={period.range.from.slice(0, 7)} height={200} />
          </div>
        </div>
      </Section>

      <Section n={5} title="Budget performance">
        {report.budgets.statuses.length ? (
          <>
            <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
              <KV label="Within budget" value={report.budgets.summary.within} />
              <KV label="Approaching limit" value={report.budgets.summary.approaching} />
              <KV label="Exceeded" value={report.budgets.summary.exceeded} />
              <KV label="Unused / overspent" value={<><Money paise={report.budgets.summary.total_unused_paise} /> / <Money paise={report.budgets.summary.total_overspent_paise} className="text-danger" /></>} />
            </div>
            <table className="w-full text-[13px]">
              <thead className="text-left text-[12px] text-fg-muted"><tr><th className="py-1.5">Budget</th><th className="text-right">Limit</th><th className="text-right">Spent</th><th className="text-right">Used</th><th className="text-right">Status</th></tr></thead>
              <tbody className="divide-y divide-border">
                {report.budgets.statuses.map((s) => (
                  <tr key={s.budget.id}>
                    <td className="py-1.5">{s.category?.name}</td>
                    <td className="num text-right">{formatPaise(s.effective_limit_paise, { decimals: 'never' })}</td>
                    <td className="num text-right">{formatPaise(s.spent_paise, { decimals: 'never' })}</td>
                    <td className={cn('num text-right', s.state === 'over' && 'text-danger')}>{s.utilisation}%</td>
                    <td className="text-right"><BudgetStateBadge s={s} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p className="text-[13px] text-fg-muted">No budgets were set for {formatMonth(monthRange(period.range.from).from)}.</p>
        )}
      </Section>

      <Section n={6} title="Financial insights">
        <InsightList insights={report.insights} />
      </Section>

      <Section n={7} title="Recommendations">
        {report.recommendations.length ? (
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px]">
            {report.recommendations.map((r) => <li key={r}>{r}</li>)}
          </ul>
        ) : (
          <p className="text-[13px] text-fg-muted">No specific recommendations — spending looks steady against last month and your budgets.</p>
        )}
        <p className="mt-3 text-[11.5px] text-fg-subtle">Recommendations are observations from your data, not guaranteed savings or financial advice.</p>
      </Section>
    </div>
  );
}
