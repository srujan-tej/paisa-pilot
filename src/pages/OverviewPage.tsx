import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowDownLeft, CalendarClock, ChevronRight, Info, Landmark, Lightbulb, PiggyBank, Plus, Settings2, TrendingDown, TrendingUp, Waves, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { useOverview } from '@/hooks/useFinance';
import { usePostRecurring, useProfile, useUpdateProfile } from '@/hooks/queries';
import { usePeriod } from '@/contexts/PeriodContext';
import { useQuickAdd } from '@/contexts/QuickAddContext';
import { categoryBreakdown, dailySeries, monthlySeries, weeklySeries, type Insight } from '@/lib/finance/analytics';
import { buildCategoryIndex, computeNetWorth, rewindBalances } from '@/lib/finance/ledger';
import { withoutNestedBudgets } from '@/lib/finance/budgets';
import { addDays, formatDate, formatMonth } from '@/lib/finance/dates';
import { formatPercent } from '@/lib/finance/money';
import { Money } from '@/components/common/Money';
import { StatTile } from '@/components/dashboard/StatTile';
import { BudgetRow } from '@/components/budgets/BudgetRow';
import { CategoryBreakdown, DailySpendChart, IncomeExpenseChart, MonthlyExpenseTrend, WeeklyChart } from '@/components/charts/Charts';
import { TransactionRow } from '@/components/transactions/TransactionList';
import { Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Progress, Segmented, Skeleton } from '@/components/ui/primitives';
import { Dialog } from '@/components/ui/overlays';
import { cn } from '@/utils/cn';
import type { BudgetStatus } from '@/lib/finance/budgets';

function greeting() {
  const h = Number(new Intl.DateTimeFormat('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date()));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function OverviewPage() {
  const o = useOverview();
  const { isCurrentMonth, custom } = usePeriod();
  const { open } = useQuickAdd();
  const nav = useNavigate();
  const [trend, setTrend] = useState<'daily' | 'cumulative' | 'weekly' | 'monthly' | 'income'>('cumulative');
  const [allowanceOpen, setAllowanceOpen] = useState(false);

  const daily = useMemo(() => dailySeries(o.transactions, o.range), [o.transactions, o.range]);
  // For the pace view: only spending covered by (top-level) budgets, so it compares like with like
  const budgetedIds = useMemo(() => {
    const idx = buildCategoryIndex(o.categories);
    const ids = new Set<string>();
    for (const s of withoutNestedBudgets(o.statuses, o.categories)) if (!s.budget.is_paused) idx.descendantsOf(s.budget.category_id).forEach((id) => ids.add(id));
    return ids;
  }, [o.statuses, o.categories]);
  const dailyBudgeted = useMemo(() => dailySeries(o.transactions, o.range, budgetedIds), [o.transactions, o.range, budgetedIds]);
  const weekly = useMemo(() => weeklySeries(o.transactions, o.range), [o.transactions, o.range]);
  const monthly = useMemo(() => monthlySeries(o.transactions, o.month, 6), [o.transactions, o.month]);
  const breakdown = useMemo(() => categoryBreakdown(o.transactions, o.categories, o.range, 'root'), [o.transactions, o.categories, o.range]);
  const recent = useMemo(
    () => [...o.transactions].filter((t) => t.transaction_date <= o.range.to).sort((a, b) => b.transaction_date.localeCompare(a.transaction_date) || b.created_at.localeCompare(a.created_at)).slice(0, 8),
    [o.transactions, o.range.to],
  );
  // Cash flow = change in net worth across the period (income − expenses ± adjustments; transfers cancel out)
  const cashFlow = useMemo(() => {
    if (!o.accounts.length) return 0;
    const begin = computeNetWorth(o.accounts, rewindBalances(o.accounts, o.balances, o.transactions, addDays(o.range.from, -1)));
    const end = computeNetWorth(o.accounts, rewindBalances(o.accounts, o.balances, o.transactions, o.range.to));
    return end.net_worth_paise - begin.net_worth_paise;
  }, [o.accounts, o.balances, o.transactions, o.range]);

  if (o.error) return <ErrorState error={o.error} />;
  if (o.loading) return <OverviewSkeleton />;

  if (!o.accounts.length) {
    return (
      <Card className="mt-6">
        <EmptyState
          icon={<Wallet />}
          title="Welcome to Sailors Mtracker"
          description="Add your first account (cash, bank, UPI or card) to start tracking where every rupee goes."
          action={
            <Button variant="primary" onClick={() => nav('/accounts?new=1')}>
              <Plus /> Add an account
            </Button>
          }
        />
      </Card>
    );
  }

  const periodLabel = custom ? 'this period' : isCurrentMonth ? 'this month' : `in ${formatMonth(o.month)}`;
  const hasBudgets = o.statuses.length > 0;
  const name = o.profile?.full_name?.split(' ')[0];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">{isCurrentMonth ? `${greeting()}${name ? `, ${name}` : ''}` : 'Overview'}</h1>
          <p className="text-[13.5px] text-fg-muted">
            {custom ? `${formatDate(custom.from)} – ${formatDate(custom.to)}` : isCurrentMonth ? `${formatDate(o.today)} · ${o.allowance.days_remaining} days left in ${formatMonth(o.month, true).split(' ')[0]}` : formatMonth(o.month)}
          </p>
        </div>
        <Button variant="primary" className="hidden sm:inline-flex" onClick={() => open()}>
          <Plus /> Add transaction
        </Button>
      </div>

      {/* Hero: spending vs budget + daily allowance */}
      <div className="grid gap-3 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-[13px] font-medium text-fg-muted">Spent {periodLabel}</p>
              <p className="mt-1 text-[34px] leading-none font-semibold tracking-tight">
                <Money paise={o.totals.expenses_paise} />
              </p>
              {o.totals.refunds_paise > 0 && (
                <p className="mt-1.5 text-[12.5px] text-fg-muted">
                  after <Money paise={o.totals.refunds_paise} /> in refunds
                </p>
              )}
            </div>
            {hasBudgets && (
              <div className="sm:text-right">
                <p className="text-[13px] font-medium text-fg-muted">Remaining budget</p>
                <p className={cn('mt-1 text-[24px] leading-none font-semibold tracking-tight', o.budgetSummary.net_remaining_paise < 0 && 'text-danger')}>
                  <Money paise={o.budgetSummary.net_remaining_paise} />
                </p>
                <p className="mt-1.5 text-[12.5px] text-fg-muted">
                  of <Money paise={o.budgetSummary.total_limit_paise} /> budgeted
                </p>
              </div>
            )}
          </div>
          {hasBudgets ? (
            <>
              <Progress
                className="mt-4 h-2.5"
                value={o.budgetSummary.total_limit_paise ? (o.budgetSummary.total_spent_paise / o.budgetSummary.total_limit_paise) * 100 : 0}
                tone={o.budgetSummary.net_remaining_paise < 0 ? 'danger' : o.budgetSummary.total_spent_paise / Math.max(1, o.budgetSummary.total_limit_paise) >= 0.7 ? 'warning' : 'positive'}
                label="Budgeted spending used"
              />
              <p className="mt-2 text-[12.5px] text-fg-muted">
                {o.budgetSummary.within} on track · {o.budgetSummary.approaching} approaching · <span className={o.budgetSummary.exceeded ? 'font-medium text-danger' : ''}>{o.budgetSummary.exceeded} over</span>
                {o.budgetSummary.total_overspent_paise > 0 && (
                  <>
                    {' '}· <Money paise={o.budgetSummary.total_overspent_paise} className="text-danger" /> overspent
                  </>
                )}
              </p>
            </>
          ) : (
            <p className="mt-4 text-[13px] text-fg-muted">
              <Link to="/budgets" className="font-medium text-fg underline-offset-2 hover:underline">
                Set monthly budgets
              </Link>{' '}
              to see what's left to spend and get alerts before you overspend.
            </p>
          )}
        </Card>

        <Card className="flex flex-col p-5">
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-medium text-fg-muted">Daily allowance</p>
            {hasBudgets && (
              <Button variant="ghost" size="icon-sm" aria-label="Choose budgets for allowance" onClick={() => setAllowanceOpen(true)}>
                <Settings2 />
              </Button>
            )}
          </div>
          {!hasBudgets ? (
            <p className="mt-2 text-[13px] text-fg-muted">Add budgets to get a suggested amount you can spend each day.</p>
          ) : !isCurrentMonth && !custom && o.allowance.days_remaining === 0 ? (
            <p className="mt-2 text-[13px] text-fg-muted">This month has ended. Pick the current month to see today's allowance.</p>
          ) : (
            <>
              <p className="mt-1 text-[30px] leading-none font-semibold tracking-tight">
                <Money paise={o.allowance.daily_paise} decimals="never" />
                <span className="text-[14px] font-medium text-fg-muted"> / day</span>
              </p>
              <p className="mt-2 text-[12.5px] text-fg-muted">
                <Money paise={o.allowance.remaining_paise} className="font-medium text-fg" /> left across {o.allowanceStatuses.length} budget{o.allowanceStatuses.length === 1 ? '' : 's'} ÷ {o.allowance.days_remaining} day{o.allowance.days_remaining === 1 ? '' : 's'} (incl. today)
              </p>
              {o.allowance.exceeded_count > 0 && (
                <p className="mt-1 text-[12px] text-danger">{o.allowance.exceeded_count} included budget{o.allowance.exceeded_count > 1 ? 's are' : ' is'} already exceeded and count as ₹0.</p>
              )}
              <p className="mt-auto flex gap-1.5 pt-3 text-[11.5px] text-fg-subtle">
                <Info className="mt-px size-3.5 shrink-0" />A suggestion, not a guaranteed safe amount — upcoming bills outside these budgets aren't included.
              </p>
            </>
          )}
        </Card>
      </div>

      {/* Key figures */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Income" icon={<ArrowDownLeft />} value={<Money paise={o.totals.income_paise} />} sub={periodLabel} />
        <StatTile
          label="Net savings"
          icon={<PiggyBank />}
          value={<Money paise={o.totals.net_savings_paise} tone={o.totals.net_savings_paise < 0 ? 'negative' : undefined} />}
          sub={o.totals.savings_rate === null ? 'No income recorded yet' : `${formatPercent(o.totals.savings_rate)} savings rate`}
          info="Net savings = income − expenses (after refunds). Savings rate = net savings ÷ income."
        />
        <StatTile
          label="Total balance"
          icon={<Landmark />}
          value={<Money paise={o.netWorth.total_balance_paise} />}
          sub={o.netWorth.liabilities_paise > 0 ? <>Net worth <Money paise={o.netWorth.net_worth_paise} /> after <Money paise={o.netWorth.liabilities_paise} /> owed</> : 'Across all tracked accounts, today'}
          info="Sum of current balances in asset accounts (cash, bank, UPI, savings). Credit-card dues are shown separately as liabilities."
        />
        <StatTile
          label="Cash flow"
          icon={<Waves />}
          value={<Money paise={cashFlow} signed tone="auto" />}
          sub={`Change in net worth ${periodLabel}`}
          info="Cash flow = net worth at the end of the period − net worth at the start. Transfers between your accounts cancel out."
        />
      </div>

      {/* Recurring due */}
      {o.due.length > 0 && <DueRecurring items={o.due} />}

      {/* Trends + categories */}
      <div className="grid gap-3 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader
            title="Spending trend"
            action={
              <Segmented
                size="sm"
                value={trend}
                onChange={setTrend}
                options={[
                  { value: 'cumulative', label: 'Pace' },
                  { value: 'daily', label: 'Daily' },
                  { value: 'weekly', label: 'Weekly' },
                  { value: 'monthly', label: '6 mo' },
                  { value: 'income', label: 'In/Out' },
                ]}
              />
            }
          />
          <CardBody>
            {trend === 'daily' || trend === 'cumulative' ? (
              <>
                {(() => {
                  const pace = trend === 'cumulative' && hasBudgets && !custom;
                  return (
                    <>
                      <DailySpendChart data={pace ? dailyBudgeted : daily} mode={trend} today={o.today} budgetTotal={pace ? o.budgetSummary.total_limit_paise : undefined} />
                      {pace && <p className="mt-2 text-[12px] text-fg-subtle">Orange: spending in budgeted categories so far. Dashed: an even pace that would use those budgets exactly by month-end. Above the dashed line means you're ahead of pace.</p>}
                    </>
                  );
                })()}
              </>
            ) : trend === 'weekly' ? (
              <WeeklyChart data={weekly} />
            ) : trend === 'monthly' ? (
              <MonthlyExpenseTrend data={monthly} height={220} />
            ) : (
              <IncomeExpenseChart data={monthly} highlight={o.month.slice(0, 7)} height={200} />
            )}
          </CardBody>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Top categories" description="Tap a category to see its transactions" />
          <CardBody className="px-3">
            <CategoryBreakdown data={breakdown} limit={5} onSelect={(id) => nav(`/transactions?category=${id ?? 'none'}&from=${o.range.from}&to=${o.range.to}`)} />
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-3 lg:grid-cols-5">
        {/* Budgets */}
        <Card className="lg:col-span-3">
          <CardHeader
            title="Budgets"
            description={hasBudgets ? `${formatMonth(o.month)} · sorted by % used` : undefined}
            action={
              <Link to="/budgets" className="flex items-center gap-0.5 text-[13px] font-medium text-fg-muted hover:text-fg">
                Manage <ChevronRight className="size-4" />
              </Link>
            }
          />
          <CardBody className="px-3">
            {hasBudgets ? (
              o.statuses.slice(0, 7).map((s) => <BudgetRow key={s.budget.id} s={s} compact onClick={() => nav(`/transactions?category=${s.budget.category_id}&from=${s.budget.period_start}&to=${s.budget.period_end}`)} />)
            ) : (
              <EmptyState title="No budgets for this month" description="Give each category a monthly limit — you'll see progress here." action={<Button onClick={() => nav('/budgets')}>Create budgets</Button>} />
            )}
          </CardBody>
        </Card>

        {/* Insights */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Quick insights"
            action={
              <Link to="/insights" className="flex items-center gap-0.5 text-[13px] font-medium text-fg-muted hover:text-fg">
                More <ChevronRight className="size-4" />
              </Link>
            }
          />
          <CardBody>
            <InsightList insights={o.insights.slice(0, 6)} />
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Recent transactions"
          action={
            <Link to="/transactions" className="flex items-center gap-0.5 text-[13px] font-medium text-fg-muted hover:text-fg">
              See all <ChevronRight className="size-4" />
            </Link>
          }
        />
        <CardBody className="px-3">
          {recent.length ? (
            recent.map((t) => <TransactionRow key={t.id} t={t} categories={o.categories} accounts={o.accounts} compact />)
          ) : (
            <EmptyState title="No transactions yet" description="Press N or tap + to record your first one." action={<Button variant="primary" onClick={() => open()}><Plus /> Add transaction</Button>} />
          )}
        </CardBody>
      </Card>

      <AllowanceDialog open={allowanceOpen} onOpenChange={setAllowanceOpen} statuses={o.statuses} />
    </div>
  );
}

export function InsightList({ insights }: { insights: Insight[] }) {
  const nav = useNavigate();
  if (!insights.length) return <p className="py-4 text-[13px] text-fg-muted">Not enough data for observations yet. Insights appear as you record more transactions — nothing here is guessed.</p>;
  return (
    <ul className="space-y-2.5">
      {insights.map((i) => {
        const Icon = i.tone === 'positive' ? TrendingDown : i.tone === 'negative' || i.tone === 'warning' ? TrendingUp : Lightbulb;
        const color = i.tone === 'positive' ? 'text-positive bg-positive-soft' : i.tone === 'negative' ? 'text-danger bg-danger-soft' : i.tone === 'warning' ? 'text-warning bg-warning-soft' : 'text-info bg-info-soft';
        return (
          <li key={i.id}>
            <button className="flex w-full gap-2.5 text-left" onClick={() => i.category_id && nav(`/transactions?category=${i.category_id}`)} disabled={!i.category_id}>
              <span className={cn('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg', color)}>
                <Icon className="size-3.5" />
              </span>
              <span>
                <span className="block text-[13.5px] leading-snug">{i.text}</span>
                {i.detail && <span className="num block text-[12px] text-fg-subtle">{i.detail}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function DueRecurring({ items }: { items: ReturnType<typeof useOverview>['due'] }) {
  const post = usePostRecurring();
  return (
    <Card className="border-info/30">
      <CardHeader title={<span className="flex items-center gap-2"><CalendarClock className="size-4 text-info" /> Recurring payments due</span>} description="Nothing is recorded until you confirm." />
      <CardBody className="space-y-2">
        {items.slice(0, 5).map(({ schedule, due }) => (
          <div key={`${schedule.id}-${due}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-2/60 px-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-[14px] font-medium">{schedule.description}</p>
              <p className="text-[12.5px] text-fg-muted">
                Due {formatDate(due)} · <Money paise={schedule.amount_paise} />
              </p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => post.mutate({ id: schedule.id, due, skip: true }, { onSuccess: () => toast('Skipped this occurrence') })}>
                Skip
              </Button>
              <Button size="sm" variant="primary" onClick={() => post.mutate({ id: schedule.id, due }, { onSuccess: (r) => toast.success(r ? 'Recorded' : 'Already recorded on another device') })}>
                Record
              </Button>
            </div>
          </div>
        ))}
      </CardBody>
    </Card>
  );
}

function AllowanceDialog({ open, onOpenChange, statuses }: { open: boolean; onOpenChange: (o: boolean) => void; statuses: BudgetStatus[] }) {
  const profile = useProfile();
  const update = useUpdateProfile();
  const current = profile.data?.allowance_category_ids ?? null;
  const [sel, setSel] = useState<Set<string>>(new Set());
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setSel(new Set(current ?? statuses.map((s) => s.budget.category_id)));
        onOpenChange(o);
      }}
      title="Budgets in your daily allowance"
      description="Choose the day-to-day budgets to include (leave out things like rent)."
      footer={
        <>
          <Button variant="ghost" onClick={() => update.mutate({ allowance_category_ids: null }, { onSuccess: () => onOpenChange(false) })}>
            Use all
          </Button>
          <Button variant="primary" loading={update.isPending} onClick={() => update.mutate({ allowance_category_ids: [...sel] }, { onSuccess: () => onOpenChange(false) })}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-1">
        {statuses.map((s) => (
          <label key={s.budget.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover:bg-surface-2">
            <input
              type="checkbox"
              className="size-4 accent-[var(--pp-fg)]"
              checked={sel.has(s.budget.category_id)}
              onChange={(e) => {
                const n = new Set(sel);
                if (e.target.checked) n.add(s.budget.category_id);
                else n.delete(s.budget.category_id);
                setSel(n);
              }}
            />
            <span className="flex-1 text-[14px]">{s.category?.name}</span>
            <span className="text-[12.5px] text-fg-muted">
              <Money paise={Math.max(0, s.remaining_paise)} /> left
            </span>
          </label>
        ))}
      </div>
    </Dialog>
  );
}

function OverviewSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-9 w-64" />
      <div className="grid gap-3 lg:grid-cols-3">
        <Skeleton className="h-40 lg:col-span-2" />
        <Skeleton className="h-40" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-72" />
    </div>
  );
}

