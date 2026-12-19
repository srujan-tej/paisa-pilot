/**
 * Rule-based analytics. Everything here is computed from the user's own transactions;
 * nothing is sent anywhere and nothing is invented. If there is not enough data for
 * an observation, the observation is simply not produced.
 */
import type { Category, DateRange, ISODate, Transaction, UUID } from '@/types/domain';
import {
  addMonths,
  dayOfWeek,
  daysInMonth,
  diffDays,
  eachDay,
  inRange,
  isWeekend,
  monthKey,
  monthRange,
  parseISODate,
  rangeDays,
  samePeriodPreviousMonth,
  startOfMonth,
  weekStart,
} from './dates';
import {
  buildCategoryIndex,
  computePeriodTotals,
  expenseContribution,
  spendingByCategory,
  spendingByRootCategory,
  type CategoryIndex,
} from './ledger';
import { formatPaise, formatPercent, percentChange, percentOf } from './money';
import type { BudgetStatus } from './budgets';

// ---------------------------------------------------------------------------
// Time series
// ---------------------------------------------------------------------------

export interface DailyPoint {
  date: ISODate;
  expenses_paise: number;
  income_paise: number;
  cumulative_paise: number;
}

/** Daily totals. `categoryIds` restricts expenses to those categories (e.g. budgeted ones). */
export function dailySeries(txs: Transaction[], range: DateRange, categoryIds?: Set<UUID>): DailyPoint[] {
  const exp = new Map<ISODate, number>();
  const inc = new Map<ISODate, number>();
  for (const t of txs) {
    if (!inRange(t.transaction_date, range)) continue;
    if (categoryIds && !(t.category_id && categoryIds.has(t.category_id))) continue;
    const e = expenseContribution(t);
    if (e) exp.set(t.transaction_date, (exp.get(t.transaction_date) ?? 0) + e);
    if (t.transaction_type === 'income') inc.set(t.transaction_date, (inc.get(t.transaction_date) ?? 0) + t.amount_paise);
  }
  let cum = 0;
  return eachDay(range).map((date) => {
    const e = exp.get(date) ?? 0;
    cum += e;
    return { date, expenses_paise: e, income_paise: inc.get(date) ?? 0, cumulative_paise: cum };
  });
}

export interface WeeklyPoint {
  week_start: ISODate;
  label: string;
  expenses_paise: number;
  days: number;
}

/** Weeks (Mon–Sun) intersecting the range; partial weeks are clipped to the range. */
export function weeklySeries(txs: Transaction[], range: DateRange): WeeklyPoint[] {
  const map = new Map<ISODate, WeeklyPoint>();
  for (const d of eachDay(range)) {
    const ws = weekStart(d);
    if (!map.has(ws)) map.set(ws, { week_start: ws, label: '', expenses_paise: 0, days: 0 });
    map.get(ws)!.days++;
  }
  for (const t of txs) {
    if (!inRange(t.transaction_date, range)) continue;
    const ws = weekStart(t.transaction_date);
    const p = map.get(ws);
    if (p) p.expenses_paise += expenseContribution(t);
  }
  const list = [...map.values()].sort((a, b) => a.week_start.localeCompare(b.week_start));
  list.forEach((p, i) => (p.label = `Week ${i + 1}`));
  return list;
}

export interface MonthlyPoint {
  month: string; // YYYY-MM
  start: ISODate;
  income_paise: number;
  expenses_paise: number;
  net_paise: number;
  savings_rate: number | null;
}

/** `count` calendar months ending with the month of `endDate`. */
export function monthlySeries(txs: Transaction[], endDate: ISODate, count: number): MonthlyPoint[] {
  const out: MonthlyPoint[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const start = startOfMonth(addMonths(startOfMonth(endDate), -i));
    const r = monthRange(start);
    const t = computePeriodTotals(txs, r);
    out.push({
      month: monthKey(start),
      start,
      income_paise: t.income_paise,
      expenses_paise: t.expenses_paise,
      net_paise: t.net_savings_paise,
      savings_rate: t.savings_rate,
    });
  }
  return out;
}

export interface CategorySlice {
  category_id: UUID | null;
  name: string;
  color: string;
  icon: string;
  spent_paise: number;
  share: number; // % of total expenses
  count: number;
}

export function categoryBreakdown(
  txs: Transaction[],
  categories: Category[],
  range: DateRange,
  level: 'root' | 'leaf' = 'root',
): CategorySlice[] {
  const index = buildCategoryIndex(categories);
  const totals = level === 'root' ? spendingByRootCategory(txs, index, range) : spendingByCategory(txs, range);
  const counts = new Map<UUID | null, number>();
  for (const t of txs) {
    if (!inRange(t.transaction_date, range) || t.transaction_type !== 'expense') continue;
    const k = level === 'root' ? index.rootOf(t.category_id) : t.category_id;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const total = [...totals.values()].reduce((a, b) => a + Math.max(0, b), 0);
  return [...totals.entries()]
    .filter(([, v]) => v !== 0)
    .map(([id, v]) => {
      const c = id ? index.byId.get(id) : undefined;
      return {
        category_id: id,
        name: id ? (level === 'leaf' ? index.pathOf(id) : c?.name ?? 'Unknown') : 'Uncategorised',
        color: c?.color ?? '#9ca3af',
        icon: c?.icon ?? 'circle',
        spent_paise: v,
        share: percentOf(Math.max(0, v), total) ?? 0,
        count: counts.get(id) ?? 0,
      };
    })
    .sort((a, b) => b.spent_paise - a.spent_paise);
}

// ---------------------------------------------------------------------------
// Comparisons
// ---------------------------------------------------------------------------

export interface Comparison {
  current_paise: number;
  previous_paise: number;
  change_paise: number;
  change_percent: number | null;
}

export function compare(current: number, previous: number): Comparison {
  return { current_paise: current, previous_paise: previous, change_paise: current - previous, change_percent: percentChange(current, previous) };
}

/** Average monthly expense over the `n` full months before the month of `date`. */
export function averageMonthlyExpenses(txs: Transaction[], date: ISODate, n: number, categoryIds?: Set<UUID>): number {
  let total = 0;
  for (let i = 1; i <= n; i++) {
    const r = monthRange(addMonths(startOfMonth(date), -i));
    for (const t of txs) {
      if (!inRange(t.transaction_date, r)) continue;
      if (categoryIds && !(t.category_id && categoryIds.has(t.category_id))) continue;
      total += expenseContribution(t);
    }
  }
  return Math.round(total / n);
}

/** Number of full months before `date` that contain at least one transaction. */
export function monthsOfHistory(txs: Transaction[], date: ISODate): number {
  const before = startOfMonth(date);
  const months = new Set<string>();
  for (const t of txs) if (t.transaction_date < before) months.add(monthKey(t.transaction_date));
  return months.size;
}

export interface MonthComparisons {
  range: DateRange;
  current: number;
  vsLastMonth: Comparison;
  vsSamePointLastMonth: Comparison;
  vs3MonthAvg: Comparison | null;
  vs6MonthAvg: Comparison | null;
}

/**
 * For the selected month. `asOf` caps the current period (today) for the "same point" comparison.
 */
export function monthComparisons(txs: Transaction[], monthDate: ISODate, asOf: ISODate): MonthComparisons {
  const full = monthRange(monthDate);
  const to = asOf < full.to ? (asOf < full.from ? full.from : asOf) : full.to;
  const current: DateRange = { from: full.from, to };
  const cur = computePeriodTotals(txs, current).expenses_paise;
  const lastFull = computePeriodTotals(txs, monthRange(addMonths(full.from, -1))).expenses_paise;
  const samePoint = computePeriodTotals(txs, samePeriodPreviousMonth(current)).expenses_paise;
  const hist = monthsOfHistory(txs, monthDate);
  return {
    range: current,
    current: cur,
    vsLastMonth: compare(cur, lastFull),
    vsSamePointLastMonth: compare(cur, samePoint),
    vs3MonthAvg: hist >= 3 ? compare(cur, averageMonthlyExpenses(txs, monthDate, 3)) : null,
    vs6MonthAvg: hist >= 6 ? compare(cur, averageMonthlyExpenses(txs, monthDate, 6)) : null,
  };
}

export interface CategoryChange {
  category_id: UUID | null;
  name: string;
  current_paise: number;
  previous_paise: number;
  change_paise: number;
  change_percent: number | null;
}

/** Root-category changes between two ranges, sorted by absolute change. */
export function categoryChanges(txs: Transaction[], categories: Category[], current: DateRange, previous: DateRange): CategoryChange[] {
  const index = buildCategoryIndex(categories);
  const a = spendingByRootCategory(txs, index, current);
  const b = spendingByRootCategory(txs, index, previous);
  const ids = new Set([...a.keys(), ...b.keys()]);
  return [...ids]
    .map((id) => {
      const cur = a.get(id) ?? 0;
      const prev = b.get(id) ?? 0;
      return {
        category_id: id,
        name: id ? index.byId.get(id)?.name ?? 'Unknown' : 'Uncategorised',
        current_paise: cur,
        previous_paise: prev,
        change_paise: cur - prev,
        change_percent: percentChange(cur, prev),
      };
    })
    .filter((c) => c.current_paise !== 0 || c.previous_paise !== 0)
    .sort((x, y) => Math.abs(y.change_paise) - Math.abs(x.change_paise));
}

// ---------------------------------------------------------------------------
// Spending patterns
// ---------------------------------------------------------------------------

export interface WeekdayWeekend {
  weekday_total_paise: number;
  weekend_total_paise: number;
  weekday_days: number;
  weekend_days: number;
  weekday_avg_paise: number;
  weekend_avg_paise: number;
}

export function weekdayVsWeekend(txs: Transaction[], range: DateRange): WeekdayWeekend {
  let wd = 0;
  let we = 0;
  let wdDays = 0;
  let weDays = 0;
  for (const d of eachDay(range)) {
    if (isWeekend(d)) weDays++;
    else wdDays++;
  }
  for (const t of txs) {
    if (!inRange(t.transaction_date, range)) continue;
    const e = expenseContribution(t);
    if (isWeekend(t.transaction_date)) we += e;
    else wd += e;
  }
  return {
    weekday_total_paise: wd,
    weekend_total_paise: we,
    weekday_days: wdDays,
    weekend_days: weDays,
    weekday_avg_paise: wdDays ? Math.round(wd / wdDays) : 0,
    weekend_avg_paise: weDays ? Math.round(we / weDays) : 0,
  };
}

export function spendingByWeekday(txs: Transaction[], range: DateRange): { day: number; total_paise: number; avg_paise: number }[] {
  const totals = Array(7).fill(0);
  const counts = Array(7).fill(0);
  for (const d of eachDay(range)) counts[dayOfWeek(d)]++;
  for (const t of txs) if (inRange(t.transaction_date, range)) totals[dayOfWeek(t.transaction_date)] += expenseContribution(t);
  // Monday first
  return [1, 2, 3, 4, 5, 6, 0].map((day) => ({ day, total_paise: totals[day], avg_paise: counts[day] ? Math.round(totals[day] / counts[day]) : 0 }));
}

export function largestExpenses(txs: Transaction[], range: DateRange, n = 5): Transaction[] {
  return txs
    .filter((t) => t.transaction_type === 'expense' && inRange(t.transaction_date, range))
    .sort((a, b) => b.amount_paise - a.amount_paise)
    .slice(0, n);
}

export function topSpendingDays(txs: Transaction[], range: DateRange, n = 5) {
  return dailySeries(txs, range)
    .filter((d) => d.expenses_paise > 0)
    .sort((a, b) => b.expenses_paise - a.expenses_paise)
    .slice(0, n);
}

// ---------------------------------------------------------------------------
// Unusual transactions
// ---------------------------------------------------------------------------

export interface UnusualFlag {
  transaction: Transaction;
  category_average_paise: number;
  category_median_paise: number;
  sample_size: number;
  multiple: number;
  reason: string;
}

/**
 * A transaction is flagged when, compared with the previous 6 months of expenses in the
 * same (leaf) category (min 5 samples):
 *   amount ≥ 2.5 × average  AND  amount > average + 2 × standard deviation  AND  amount ≥ ₹200
 * This is a heads-up, not a fraud judgement.
 */
export function detectUnusualTransactions(txs: Transaction[], range: DateRange, categories: Category[]): UnusualFlag[] {
  const index = buildCategoryIndex(categories);
  const expenses = txs.filter((t) => t.transaction_type === 'expense' && t.category_id);
  const byCat = new Map<UUID, Transaction[]>();
  for (const t of expenses) {
    if (!byCat.has(t.category_id!)) byCat.set(t.category_id!, []);
    byCat.get(t.category_id!)!.push(t);
  }
  const flags: UnusualFlag[] = [];
  for (const t of expenses) {
    if (!inRange(t.transaction_date, range)) continue;
    const windowStart = addMonths(t.transaction_date, -6);
    const hist = byCat
      .get(t.category_id!)!
      .filter((h) => h.id !== t.id && h.transaction_date >= windowStart && h.transaction_date <= t.transaction_date)
      .map((h) => h.amount_paise);
    if (hist.length < 5) continue;
    const mean = hist.reduce((a, b) => a + b, 0) / hist.length;
    const sd = Math.sqrt(hist.reduce((a, b) => a + (b - mean) ** 2, 0) / hist.length);
    const sorted = [...hist].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    if (t.amount_paise >= 2.5 * mean && t.amount_paise > mean + 2 * sd && t.amount_paise >= 20000) {
      const multiple = Math.round((t.amount_paise / mean) * 10) / 10;
      const name = index.byId.get(t.category_id!)?.name ?? 'this category';
      flags.push({
        transaction: t,
        category_average_paise: Math.round(mean),
        category_median_paise: median,
        sample_size: hist.length,
        multiple,
        reason: `Your average ${name} expense is ${formatPaise(Math.round(mean))} (based on ${hist.length} transactions in the last 6 months), but this one is ${formatPaise(t.amount_paise)} — ${multiple}× the average.`,
      });
    }
  }
  return flags.sort((a, b) => b.multiple - a.multiple);
}

// ---------------------------------------------------------------------------
// Recurring detection
// ---------------------------------------------------------------------------

export interface RecurringCandidate {
  key: string;
  label: string;
  category_id: UUID | null;
  account_id: UUID;
  transaction_type: 'expense' | 'income';
  typical_amount_paise: number;
  occurrences: number;
  cadence: 'weekly' | 'monthly';
  last_date: ISODate;
  next_expected: ISODate;
  transaction_ids: UUID[];
}

const normalise = (s: string | null) => (s ?? '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();

/**
 * Groups expenses/income by merchant (or description) + category. A group is recurring when it has
 * ≥3 occurrences with consistent amounts (each within 15% of the median) and regular gaps
 * (monthly: 25–35 days, weekly: 6–8 days).
 */
export function detectRecurring(txs: Transaction[], asOf: ISODate): RecurringCandidate[] {
  const groups = new Map<string, Transaction[]>();
  for (const t of txs) {
    if (t.transaction_type !== 'expense' && t.transaction_type !== 'income') continue;
    if (t.recurring_id) continue; // already scheduled
    const label = normalise(t.merchant) || normalise(t.description);
    if (!label) continue;
    const key = `${t.transaction_type}|${label}|${t.category_id ?? ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }
  const out: RecurringCandidate[] = [];
  for (const [key, list] of groups) {
    if (list.length < 3) continue;
    list.sort((a, b) => a.transaction_date.localeCompare(b.transaction_date));
    const amounts = list.map((t) => t.amount_paise).sort((a, b) => a - b);
    const median = amounts[Math.floor(amounts.length / 2)];
    if (!list.every((t) => Math.abs(t.amount_paise - median) <= median * 0.15)) continue;
    const gaps = list.slice(1).map((t, i) => diffDays(t.transaction_date, list[i].transaction_date));
    let cadence: 'weekly' | 'monthly' | null = null;
    if (gaps.every((g) => g >= 25 && g <= 35)) cadence = 'monthly';
    else if (gaps.every((g) => g >= 6 && g <= 8)) cadence = 'weekly';
    if (!cadence) continue;
    const last = list[list.length - 1];
    // Ignore stale series (nothing in the last two cycles)
    if (diffDays(asOf, last.transaction_date) > (cadence === 'monthly' ? 70 : 21)) continue;
    const next = cadence === 'monthly' ? addMonths(last.transaction_date, 1) : diffAdd(last.transaction_date, 7);
    out.push({
      key,
      label: last.merchant || last.description || 'Recurring',
      category_id: last.category_id,
      account_id: last.account_id,
      transaction_type: last.transaction_type as 'expense' | 'income',
      typical_amount_paise: median,
      occurrences: list.length,
      cadence,
      last_date: last.transaction_date,
      next_expected: next,
      transaction_ids: list.map((t) => t.id),
    });
  }
  return out.sort((a, b) => b.typical_amount_paise - a.typical_amount_paise);
}

function diffAdd(d: ISODate, n: number) {
  const { y, m, day } = parseISODate(d);
  const ms = Date.UTC(y, m - 1, day) + n * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Forecast
// ---------------------------------------------------------------------------

export interface Forecast {
  elapsed_days: number;
  total_days: number;
  spent_so_far_paise: number;
  projected_expenses_paise: number;
  income_so_far_paise: number;
  expected_income_paise: number;
  projected_savings_paise: number;
  method: string;
  basis_months: number;
}

/**
 * Projected month total = spent so far + remaining days × blended daily rate, where
 * blended rate = w × (this month's daily rate) + (1 − w) × (average daily rate of the
 * previous 3 months), and w = elapsed days ÷ days in month. With no history, only the
 * current run-rate is used. Expected income = max(income so far, 3-month average income).
 */
export function forecastMonth(txs: Transaction[], monthDate: ISODate, asOf: ISODate, categoryIds?: Set<UUID>): Forecast {
  const r = monthRange(monthDate);
  const { y, m } = parseISODate(r.from);
  const total = daysInMonth(y, m);
  const elapsed = asOf < r.from ? 0 : asOf > r.to ? total : diffDays(asOf, r.from) + 1;
  const filter = (t: Transaction) => !categoryIds || (t.category_id !== null && categoryIds.has(t.category_id));
  const current: DateRange = { from: r.from, to: elapsed ? (asOf > r.to ? r.to : asOf) : r.from };
  let spent = 0;
  let income = 0;
  for (const t of txs) {
    if (!inRange(t.transaction_date, current) || elapsed === 0) continue;
    if (filter(t)) spent += expenseContribution(t);
    if (t.transaction_type === 'income' && !categoryIds) income += t.amount_paise;
  }
  const hist = Math.min(3, monthsOfHistory(txs, monthDate));
  let histDaily = 0;
  let histIncome = 0;
  if (hist > 0) {
    let days = 0;
    let exp = 0;
    for (let i = 1; i <= hist; i++) {
      const pr = monthRange(addMonths(r.from, -i));
      days += rangeDays(pr);
      for (const t of txs) {
        if (!inRange(t.transaction_date, pr)) continue;
        if (filter(t)) exp += expenseContribution(t);
        if (t.transaction_type === 'income') histIncome += t.amount_paise;
      }
    }
    histDaily = exp / days;
    histIncome = histIncome / hist;
  }
  const curDaily = elapsed ? spent / elapsed : 0;
  const w = elapsed / total;
  const rate = hist > 0 ? w * curDaily + (1 - w) * histDaily : curDaily;
  const projected = Math.round(spent + Math.max(0, total - elapsed) * Math.max(0, rate));
  const expectedIncome = categoryIds ? 0 : Math.max(income, Math.round(histIncome));
  return {
    elapsed_days: elapsed,
    total_days: total,
    spent_so_far_paise: spent,
    projected_expenses_paise: projected,
    income_so_far_paise: income,
    expected_income_paise: expectedIncome,
    projected_savings_paise: expectedIncome - projected,
    method: hist > 0 ? `Blend of this month's pace and your ${hist}-month average` : "Based on this month's pace only (no earlier history yet)",
    basis_months: hist,
  };
}

export interface BudgetRisk {
  status: BudgetStatus;
  projected_paise: number;
  projected_over_paise: number;
}

export function budgetRisks(statuses: BudgetStatus[], txs: Transaction[], categories: Category[], monthDate: ISODate, asOf: ISODate): BudgetRisk[] {
  const index = buildCategoryIndex(categories);
  return statuses
    .filter((s) => !s.budget.is_paused)
    .map((s) => {
      const f = forecastMonth(txs, monthDate, asOf, index.descendantsOf(s.budget.category_id));
      return { status: s, projected_paise: f.projected_expenses_paise, projected_over_paise: f.projected_expenses_paise - s.effective_limit_paise };
    })
    .filter((r) => r.projected_over_paise > 0 && r.status.state !== 'over')
    .sort((a, b) => b.projected_over_paise - a.projected_over_paise);
}

// ---------------------------------------------------------------------------
// Insights
// ---------------------------------------------------------------------------

export type InsightTone = 'positive' | 'neutral' | 'warning' | 'negative';

export interface Insight {
  id: string;
  tone: InsightTone;
  text: string;
  category_id?: UUID | null;
  /** The numbers behind the sentence, for transparency */
  detail?: string;
}

interface InsightInput {
  transactions: Transaction[];
  categories: Category[];
  budgetStatuses: BudgetStatus[];
  monthDate: ISODate;
  today: ISODate;
}

/** Generate observations from real data only. Each rule requires enough data to be meaningful. */
export function generateInsights({ transactions: txs, categories, budgetStatuses, monthDate, today }: InsightInput): Insight[] {
  const out: Insight[] = [];
  const index = buildCategoryIndex(categories);
  const full = monthRange(monthDate);
  const isCurrent = today >= full.from && today <= full.to;
  const cur: DateRange = { from: full.from, to: isCurrent ? today : full.to };
  const prevSame = isCurrent ? samePeriodPreviousMonth(cur) : monthRange(addMonths(full.from, -1));
  const label = isCurrent ? 'the same point last month' : 'last month';

  const curTotal = computePeriodTotals(txs, cur);
  const prevTotal = computePeriodTotals(txs, prevSame);

  if (curTotal.expenses_paise > 0 && prevTotal.expenses_paise > 0) {
    const pc = percentChange(curTotal.expenses_paise, prevTotal.expenses_paise)!;
    if (Math.abs(pc) >= 5) {
      out.push({
        id: 'total-vs-prev',
        tone: pc > 0 ? 'warning' : 'positive',
        text: `Your total expenses are ${formatPercent(Math.abs(pc))} ${pc > 0 ? 'higher' : 'lower'} than ${label}.`,
        detail: `${formatPaise(curTotal.expenses_paise)} vs ${formatPaise(prevTotal.expenses_paise)}`,
      });
    }
  }

  // Largest category
  const rootSpend = [...spendingByRootCategory(txs, index, cur).entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (rootSpend.length) {
    const [id, v] = rootSpend[0];
    const share = percentOf(v, curTotal.expenses_paise);
    out.push({
      id: 'largest-category',
      tone: 'neutral',
      category_id: id,
      text: `Your largest expense ${isCurrent ? 'this month' : 'that month'} is ${id ? index.byId.get(id)?.name : 'Uncategorised'} — ${formatPaise(v)}${share !== null ? ` (${formatPercent(share)} of spending)` : ''}.`,
    });
  }

  // Leaf-category changes vs comparable period (min ₹300 change and 20%)
  const leafCur = spendingByCategory(txs, cur);
  const leafPrev = spendingByCategory(txs, prevSame);
  const changes: { insight: Insight; magnitude: number }[] = [];
  for (const id of new Set([...leafCur.keys(), ...leafPrev.keys()])) {
    if (!id) continue;
    const a = leafCur.get(id) ?? 0;
    const b = leafPrev.get(id) ?? 0;
    if (b <= 0 || a <= 0) continue;
    const pc = percentChange(a, b)!;
    if (Math.abs(pc) >= 20 && Math.abs(a - b) >= 30000) {
      const name = index.byId.get(id)?.name ?? 'a category';
      changes.push({
        magnitude: Math.abs(a - b),
        insight: {
          id: `cat-change-${id}`,
          tone: pc > 0 ? 'warning' : 'positive',
          category_id: id,
          text: `You spent ${formatPercent(Math.abs(pc))} ${pc > 0 ? 'more' : 'less'} on ${name.toLowerCase()} compared with ${label}.`,
          detail: `${formatPaise(a)} vs ${formatPaise(b)} (${formatPaise(a - b, { signed: true })})`,
        },
      });
    }
  }
  changes.sort((x, y) => y.magnitude - x.magnitude);
  out.push(...changes.slice(0, 3).map((c) => c.insight));

  // Vs 3-month average, for root categories (only for completed or late-month views)
  if (monthsOfHistory(txs, monthDate) >= 3) {
    for (const [id, v] of rootSpend.slice(0, 6)) {
      if (!id) continue;
      const avg = averageMonthlyExpenses(txs, monthDate, 3, index.descendantsOf(id));
      if (avg <= 0) continue;
      // Compare pro-rata when the month is in progress
      const { y, m } = parseISODate(full.from);
      const frac = rangeDays(cur) / daysInMonth(y, m);
      const expected = Math.round(avg * frac);
      const pc = percentChange(v, expected)!;
      if (pc <= -20) {
        out.push({
          id: `below-avg-${id}`,
          tone: 'positive',
          category_id: id,
          text: `${index.byId.get(id)?.name} spending is lower than your three-month average${isCurrent ? ' for this point in the month' : ''}.`,
          detail: `${formatPaise(v)} vs ${formatPaise(expected)} typical`,
        });
      }
    }
  }

  // Budget usage
  for (const s of budgetStatuses) {
    if (s.budget.is_paused || !s.category) continue;
    if (s.state === 'over') {
      out.push({ id: `budget-over-${s.budget.id}`, tone: 'negative', category_id: s.category.id, text: `You have exceeded your ${s.category.name} budget by ${formatPaise(s.overspent_paise)}.` });
    } else if (s.utilisation >= 80) {
      out.push({ id: `budget-high-${s.budget.id}`, tone: 'warning', category_id: s.category.id, text: `You have already used ${formatPercent(s.utilisation)} of your ${s.category.name} budget.` });
    }
  }

  // Weekend vs weekday (needs at least 2 weekends of data in the period)
  const ww = weekdayVsWeekend(txs, cur);
  if (ww.weekend_days >= 4 && ww.weekday_days >= 8 && ww.weekday_avg_paise > 0) {
    const pc = percentChange(ww.weekend_avg_paise, ww.weekday_avg_paise)!;
    if (pc >= 30) {
      out.push({
        id: 'weekend',
        tone: 'neutral',
        text: `You spend ${formatPercent(pc)} more per day on weekends than on weekdays.`,
        detail: `${formatPaise(ww.weekend_avg_paise)}/day vs ${formatPaise(ww.weekday_avg_paise)}/day`,
      });
    }
  }

  // Three-month rising trend for root categories (completed months)
  const trend = risingCategories(txs, index, monthDate, 3);
  for (const t of trend.slice(0, 2)) {
    out.push({
      id: `trend-${t.id}`,
      tone: 'warning',
      category_id: t.id,
      text: `${t.name} spending has increased for ${t.months} months in a row.`,
      detail: t.values.map((v) => formatPaise(v)).join(' → '),
    });
  }

  return out;
}

/** Root categories whose completed-month spending strictly increased for the last `n` months. */
export function risingCategories(txs: Transaction[], index: CategoryIndex, monthDate: ISODate, n: number) {
  const out: { id: UUID; name: string; months: number; values: number[] }[] = [];
  const roots = index.children.get(null) ?? [];
  for (const root of roots) {
    const ids = index.descendantsOf(root.id);
    const values: number[] = [];
    for (let i = n; i >= 1; i--) {
      const r = monthRange(addMonths(startOfMonth(monthDate), -i));
      let v = 0;
      for (const t of txs) if (inRange(t.transaction_date, r) && t.category_id && ids.has(t.category_id)) v += expenseContribution(t);
      values.push(v);
    }
    if (values[0] > 0 && values.every((v, i) => i === 0 || v > values[i - 1]) && values[n - 1] - values[0] >= 30000) {
      out.push({ id: root.id, name: root.name, months: n, values });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Financial health (transparent indicators, no opaque score)
// ---------------------------------------------------------------------------

export type IndicatorStatus = 'good' | 'fair' | 'attention' | 'na';

export interface HealthIndicator {
  key: string;
  label: string;
  value: string;
  status: IndicatorStatus;
  explanation: string;
}

export function financialHealth(
  txs: Transaction[],
  categories: Category[],
  statuses: BudgetStatus[],
  monthDate: ISODate,
  recurringPaise: number,
  /** Full-month expense base for the recurring share (e.g. the forecast while the month is in progress) */
  monthExpenseBasePaise?: number,
): HealthIndicator[] {
  const r = monthRange(monthDate);
  const t = computePeriodTotals(txs, r);
  const index = buildCategoryIndex(categories);
  const out: HealthIndicator[] = [];

  const sr = t.savings_rate;
  out.push({
    key: 'savings_rate',
    label: 'Savings rate',
    value: formatPercent(sr),
    status: sr === null ? 'na' : sr >= 20 ? 'good' : sr >= 5 ? 'fair' : 'attention',
    explanation: 'Net savings ÷ income. Good ≥ 20%, fair ≥ 5%.',
  });

  const active = statuses.filter((s) => !s.budget.is_paused);
  const within = active.filter((s) => s.state !== 'over').length;
  const adherence = active.length ? Math.round((within / active.length) * 100) : null;
  out.push({
    key: 'budget_adherence',
    label: 'Budget adherence',
    value: adherence === null ? '—' : `${within} of ${active.length} within limit`,
    status: adherence === null ? 'na' : adherence >= 90 ? 'good' : adherence >= 70 ? 'fair' : 'attention',
    explanation: 'Share of budgets not exceeded. Good ≥ 90%, fair ≥ 70%.',
  });

  const hist = monthsOfHistory(txs, monthDate);
  if (hist >= 3) {
    const avg = averageMonthlyExpenses(txs, monthDate, 3);
    const g = percentChange(t.expenses_paise, avg);
    out.push({
      key: 'expense_growth',
      label: 'Expense growth',
      value: formatPercent(g, { signed: true }),
      status: g === null ? 'na' : g <= 0 ? 'good' : g <= 10 ? 'fair' : 'attention',
      explanation: 'This month vs your 3-month average. Good ≤ 0%, fair ≤ 10%.',
    });
  } else {
    out.push({ key: 'expense_growth', label: 'Expense growth', value: '—', status: 'na', explanation: 'Needs 3 months of history.' });
  }

  out.push({
    key: 'income_vs_expenses',
    label: 'Income vs expenses',
    value: t.income_paise ? `${formatPaise(t.income_paise, { compact: true })} vs ${formatPaise(t.expenses_paise, { compact: true })}` : '—',
    status: t.income_paise === 0 ? 'na' : t.expenses_paise <= t.income_paise ? 'good' : 'attention',
    explanation: 'Spending should stay below income.',
  });

  const roots = [...spendingByRootCategory(txs, index, r).values()].filter((v) => v > 0).sort((a, b) => b - a);
  const top = roots[0] ?? 0;
  const conc = percentOf(top, t.expenses_paise);
  out.push({
    key: 'concentration',
    label: 'Spending concentration',
    value: conc === null ? '—' : `${formatPercent(conc)} in top category`,
    status: conc === null ? 'na' : conc <= 35 ? 'good' : conc <= 50 ? 'fair' : 'attention',
    explanation: 'Share of spending in your single largest category (rent often dominates — use judgement).',
  });

  const rshare = percentOf(recurringPaise, Math.max(monthExpenseBasePaise ?? 0, t.expenses_paise));
  out.push({
    key: 'recurring_share',
    label: 'Recurring expense share',
    value: rshare === null ? '—' : formatPercent(rshare),
    status: rshare === null ? 'na' : rshare <= 50 ? 'good' : rshare <= 65 ? 'fair' : 'attention',
    explanation: 'Monthly recurring costs ÷ the month\'s total expenses (projected while the month is in progress). Lower leaves more flexibility.',
  });

  if (hist >= 2) {
    const series = monthlySeries(txs, addMonths(r.from, -1), 3).filter((m) => m.income_paise > 0);
    const rates = series.map((m) => m.savings_rate ?? 0);
    const improving = rates.length >= 2 && rates[rates.length - 1] >= rates[0];
    out.push({
      key: 'trend',
      label: 'Monthly trend',
      value: rates.length >= 2 ? `${formatPercent(rates[0])} → ${formatPercent(rates[rates.length - 1])}` : '—',
      status: rates.length < 2 ? 'na' : improving ? 'good' : 'fair',
      explanation: 'Savings rate across the previous completed months.',
    });
  }
  return out;
}
