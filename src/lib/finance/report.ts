/** Assembles a full report for any date range from the calculation modules. */
import type { Account, Budget, Category, DateRange, RecurringTransaction, Transaction, UUID } from '@/types/domain';
import {
  categoryBreakdown,
  categoryChanges,
  detectRecurring,
  generateInsights,
  largestExpenses,
  monthlySeries,
  topSpendingDays,
  weekdayVsWeekend,
  weeklySeries,
  averageMonthlyExpenses,
  monthsOfHistory,
  compare,
  type Insight,
} from './analytics';
import { budgetsForMonth, computeBudgetStatuses, summariseBudgets } from './budgets';
import { addDays, addMonths, monthRange, samePeriodPreviousMonth, startOfMonth } from './dates';
import { buildCategoryIndex, computePeriodTotals, computeNetWorth, rewindBalances, type AccountBalance } from './ledger';
import { formatPaise } from './money';
import { monthlyEquivalentPaise, unscheduledPatterns } from './recurring';

export interface ReportInput {
  range: DateRange;
  /** Must include ≥6 months before range.from (for comparisons) and everything after range.from up to today (for balances) */
  transactions: Transaction[];
  /** Current all-time balances (from the database view or computed) */
  currentBalances: Map<UUID, AccountBalance>;
  categories: Category[];
  accounts: Account[];
  budgets: Budget[];
  recurring: RecurringTransaction[];
  today: string;
  /** Restrict to one category tree */
  categoryId?: UUID | null;
  /** Restrict to one account */
  accountId?: UUID | null;
}

export function buildReport(input: ReportInput) {
  const { range, categories, accounts, budgets, today } = input;
  const index = buildCategoryIndex(categories);
  let txs = input.transactions;
  if (input.accountId) {
    txs = txs.filter((t) => t.account_id === input.accountId || t.transfer_to_account_id === input.accountId);
  }
  if (input.categoryId) {
    const ids = index.descendantsOf(input.categoryId);
    txs = txs.filter((t) => t.category_id && ids.has(t.category_id));
  }
  const totals = computePeriodTotals(txs, range);

  const scopeAccounts = input.accountId ? accounts.filter((a) => a.id === input.accountId) : accounts;
  const allTx = input.transactions;
  const begin = computeNetWorth(scopeAccounts, rewindBalances(scopeAccounts, input.currentBalances, allTx, addDays(range.from, -1)));
  const end = computeNetWorth(scopeAccounts, rewindBalances(scopeAccounts, input.currentBalances, allTx, range.to));

  const monthBudgets = budgetsForMonth(budgets, range.from).filter((b) => !b.is_paused);
  const scopedBudgets = input.categoryId ? monthBudgets.filter((b) => index.descendantsOf(input.categoryId!).has(b.category_id)) : monthBudgets;
  const statuses = computeBudgetStatuses(scopedBudgets, budgets, allTx, categories);
  const budgetSummary = summariseBudgets(statuses);

  const breakdown = categoryBreakdown(txs, categories, range, 'root').map((slice) => {
    const st = statuses.find((s) => s.budget.category_id === slice.category_id);
    return { ...slice, budget: st ?? null };
  });
  const leafBreakdown = categoryBreakdown(txs, categories, range, 'leaf');

  // While the period is in progress, compare like-for-like (same number of days last month)
  const inProgress = today >= range.from && today < range.to;
  const effective = inProgress ? { from: range.from, to: today } : range;
  const prevRange = inProgress ? samePeriodPreviousMonth(effective) : monthRange(addMonths(startOfMonth(range.from), -1));
  const comparisonLabel = inProgress ? 'the same point last month' : 'last month';
  const changes = categoryChanges(txs, categories, effective, prevRange);
  const prevTotals = computePeriodTotals(txs, prevRange);
  const hist = monthsOfHistory(txs, range.from);

  const freq = new Map<UUID | null, number>();
  for (const t of txs) if (t.transaction_type === 'expense' && t.transaction_date >= range.from && t.transaction_date <= range.to) freq.set(t.category_id, (freq.get(t.category_id) ?? 0) + 1);
  const mostFrequent = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id, count]) => ({ category_id: id, name: index.pathOf(id), count }));

  const scheduled = input.recurring.filter((r) => r.is_active && r.transaction_type === 'expense');
  const detected = unscheduledPatterns(detectRecurring(txs, today).filter((d) => d.transaction_type === 'expense'), scheduled);
  const recurringMonthly = scheduled.reduce((a, r) => a + monthlyEquivalentPaise(r), 0) + detected.filter((d) => d.cadence === 'monthly').reduce((a, d) => a + d.typical_amount_paise, 0);

  const insights: Insight[] = generateInsights({ transactions: txs, categories, budgetStatuses: statuses, monthDate: range.from, today });

  const recommendations: string[] = [];
  for (const c of changes.filter((c) => c.change_paise > 50000).slice(0, 3)) {
    recommendations.push(`You spent ${formatPaise(c.change_paise)} more on ${c.name} than at ${comparisonLabel}. Keeping it to that level would free up roughly that amount.`);
  }
  for (const s of statuses.filter((s) => s.state === 'over').slice(0, 3)) {
    const weekly = Math.ceil(s.overspent_paise / 4 / 100) * 100;
    recommendations.push(`${s.category?.name ?? 'A category'} went ${formatPaise(s.overspent_paise)} over budget. Cutting about ${formatPaise(weekly)} per week would cover that next month — or raise the budget if it was unrealistic.`);
  }
  if (totals.savings_rate !== null && totals.savings_rate < 10 && totals.income_paise > 0) {
    recommendations.push(`Your savings rate is ${totals.savings_rate}%. Every ₹1,000 cut from monthly spending adds about ${((100000 / totals.income_paise) * 100).toFixed(1)} percentage points.`);
  }
  if (budgetSummary.total_unused_paise > 0 && statuses.length) {
    recommendations.push(`${formatPaise(budgetSummary.total_unused_paise)} of budgeted money is unused so far. Consider moving it to savings at month-end.`);
  }

  return {
    range,
    totals,
    balances: { beginning_paise: begin.net_worth_paise, ending_paise: end.net_worth_paise, change_paise: end.net_worth_paise - begin.net_worth_paise },
    breakdown,
    leafBreakdown,
    patterns: {
      topDays: topSpendingDays(txs, range, 5),
      weeks: weeklySeries(txs, range).sort((a, b) => b.expenses_paise - a.expenses_paise),
      weekdayWeekend: weekdayVsWeekend(txs, range),
      mostFrequent,
      largest: largestExpenses(txs, range, 8),
      recurring: { scheduled, detected, monthly_paise: recurringMonthly },
    },
    comparisons: {
      label: comparisonLabel,
      previous: compare(computePeriodTotals(txs, effective).expenses_paise, prevTotals.expenses_paise),
      previousIncome: compare(computePeriodTotals(txs, effective).income_paise, prevTotals.income_paise),
      avg3: hist >= 3 ? compare(totals.expenses_paise, averageMonthlyExpenses(txs, range.from, 3)) : null,
      sixMonth: monthlySeries(txs, range.from, 6),
      increases: changes.filter((c) => c.change_paise > 0).slice(0, 5),
      decreases: changes.filter((c) => c.change_paise < 0).slice(0, 5),
    },
    budgets: { statuses, summary: budgetSummary },
    insights,
    recommendations,
  };
}

export type Report = ReturnType<typeof buildReport>;
