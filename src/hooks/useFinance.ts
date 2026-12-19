/**
 * Derived financial views for a period, computed with the pure functions in lib/finance.
 * Components consume these instead of doing maths themselves.
 */
import { useMemo } from 'react';
import type { Account, Budget, Category, DateRange, ISODate, Transaction } from '@/types/domain';
import { usePeriod } from '@/contexts/PeriodContext';
import { useAccounts, useTransactionsInRange, useBalances, useBudgets, useCategories, useNotificationPrefs, useProfile, useRecurring } from './queries';
import { computeNetWorth, computePeriodTotals, type AccountBalance } from '@/lib/finance/ledger';
import { budgetsForMonth, computeBudgetStatuses, computeDailyAllowance, summariseBudgets, withoutNestedBudgets, type BudgetStatus } from '@/lib/finance/budgets';
import { generateInsights } from '@/lib/finance/analytics';
import { dueOccurrences } from '@/lib/finance/recurring';
import { addMonths, endOfMonth, startOfMonth } from '@/lib/finance/dates';

export interface FinanceData {
  loading: boolean;
  error: Error | null;
  transactions: Transaction[];
  categories: Category[];
  accounts: Account[];
  budgets: Budget[];
  balances: Map<string, AccountBalance>;
}

export function useFinanceData(): FinanceData & { range: DateRange; month: ISODate; today: ISODate } {
  const { month, today, range } = usePeriod();
  // 6 months of history before the period (for comparisons) through today (for balance rewinds)
  const windowFrom = addMonths(startOfMonth(range.from < month ? range.from : month), -6);
  const monthEnd = endOfMonth(month);
  const windowTo = [range.to, today, monthEnd].sort().at(-1)!;
  const tx = useTransactionsInRange({ from: windowFrom, to: windowTo });
  const cats = useCategories();
  const accs = useAccounts();
  const buds = useBudgets();
  const bals = useBalances();
  const balances = useMemo(() => new Map((bals.data ?? []).map((b) => [b.account_id, b])), [bals.data]);
  return {
    loading: tx.isLoading || cats.isLoading || accs.isLoading || buds.isLoading || bals.isLoading,
    error: (tx.error || cats.error || accs.error || buds.error || bals.error) as Error | null,
    transactions: tx.data ?? [],
    categories: cats.data ?? [],
    accounts: accs.data ?? [],
    budgets: buds.data ?? [],
    balances,
    range,
    month,
    today,
  };
}

export function useBudgetStatuses(monthDate: ISODate, data: FinanceData): BudgetStatus[] {
  const prefs = useNotificationPrefs();
  const thresholds = prefs.data?.alert_thresholds ?? [50, 70, 85, 100];
  const approaching = thresholds.find((t) => t >= 60 && t < 100) ?? 70;
  const warning = [...thresholds].reverse().find((t) => t > approaching && t < 100) ?? 85;
  return useMemo(() => {
    const monthBudgets = budgetsForMonth(data.budgets, monthDate);
    return computeBudgetStatuses(monthBudgets, data.budgets, data.transactions, data.categories, { approaching, warning }).sort(
      (a, b) => b.utilisation - a.utilisation,
    );
  }, [data.budgets, data.transactions, data.categories, monthDate, approaching, warning]);
}

export function useOverview() {
  const data = useFinanceData();
  const profile = useProfile();
  const recurring = useRecurring();
  const statuses = useBudgetStatuses(data.month, data);
  const totals = useMemo(() => computePeriodTotals(data.transactions, data.range), [data.transactions, data.range]);
  const netWorth = useMemo(() => computeNetWorth(data.accounts, data.balances), [data.accounts, data.balances]);
  const topStatuses = useMemo(() => withoutNestedBudgets(statuses, data.categories), [statuses, data.categories]);
  const budgetSummary = useMemo(() => summariseBudgets(topStatuses), [topStatuses]);
  const allowanceIds = profile.data?.allowance_category_ids ?? null;
  const allowanceStatuses = useMemo(
    () => (allowanceIds ? statuses : topStatuses).filter((s) => !s.budget.is_paused && (!allowanceIds || allowanceIds.includes(s.budget.category_id))),
    [statuses, topStatuses, allowanceIds],
  );
  const allowance = useMemo(() => computeDailyAllowance(allowanceStatuses, data.today, data.month), [allowanceStatuses, data.today, data.month]);
  const insights = useMemo(
    () => generateInsights({ transactions: data.transactions, categories: data.categories, budgetStatuses: statuses, monthDate: data.month, today: data.today }),
    [data.transactions, data.categories, statuses, data.month, data.today],
  );
  const due = useMemo(
    () => (recurring.data ?? []).flatMap((r) => dueOccurrences(r, data.today, 3).map((d) => ({ schedule: r, due: d }))),
    [recurring.data, data.today],
  );
  return { ...data, statuses, totals, netWorth, budgetSummary, allowance, allowanceStatuses, insights, due, profile: profile.data };
}
