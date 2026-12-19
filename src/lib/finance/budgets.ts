/**
 * Budget calculations.
 *
 *  Remaining     = effective limit − net spending (can be negative)
 *  Utilisation % = net spending ÷ effective limit × 100 (NOT capped at 100)
 *  Overspending  = max(0, net spending − effective limit)
 *  Effective limit = limit + rolled-over unused funds from the previous period (if rollover is on)
 *
 * A budget on a parent category covers the parent and all of its subcategories.
 */
import type { Budget, Category, DateRange, ISODate, Transaction, UUID } from '@/types/domain';
import { addDays, daysRemainingInMonth, monthRange } from './dates';
import { buildCategoryIndex, spendingForCategoryTree, type CategoryIndex } from './ledger';

export type BudgetState = 'comfortable' | 'approaching' | 'warning' | 'exhausted' | 'over';

export interface BudgetStatus {
  budget: Budget;
  category: Category | undefined;
  limit_paise: number;
  rollover_paise: number;
  effective_limit_paise: number;
  spent_paise: number;
  remaining_paise: number;
  overspent_paise: number;
  /** Unbounded utilisation, e.g. 112.5 */
  utilisation: number;
  /** For progress bars only (0–100) */
  bar_percent: number;
  state: BudgetState;
}

export interface StateThresholds {
  approaching: number; // default 70
  warning: number; // default 85
}

export const DEFAULT_ALERT_THRESHOLDS = [50, 70, 85, 100];

export function budgetState(utilisation: number, spent: number, limit: number, t: StateThresholds = { approaching: 70, warning: 85 }): BudgetState {
  if (spent > limit) return 'over';
  if (utilisation >= 100) return 'exhausted';
  if (utilisation >= t.warning) return 'warning';
  if (utilisation >= t.approaching) return 'approaching';
  return 'comfortable';
}

/** Utilisation with one decimal using integer arithmetic. Zero limit: 0% if nothing spent, else Infinity-like 999.9. */
export function utilisationPercent(spent: number, limit: number): number {
  if (limit <= 0) return spent > 0 ? 999.9 : 0;
  return Math.round((spent * 1000) / limit) / 10;
}

export function calcBudgetNumbers(limit: number, spent: number, rollover = 0) {
  const effective = limit + rollover;
  const remaining = effective - spent;
  const utilisation = utilisationPercent(spent, effective);
  return {
    effective_limit_paise: effective,
    remaining_paise: remaining,
    overspent_paise: Math.max(0, spent - effective),
    utilisation,
    bar_percent: Math.max(0, Math.min(100, utilisation)),
  };
}

function rangeOf(b: Budget): DateRange {
  return { from: b.period_start, to: b.period_end };
}

/**
 * Compute rollover for each budget: unused funds (positive remaining only) from the
 * immediately preceding period of the same category, chained while rollover stays enabled.
 */
export function computeRollovers(
  budgets: Budget[],
  transactions: Transaction[],
  index: CategoryIndex,
): Map<UUID, number> {
  const out = new Map<UUID, number>();
  const byCat = new Map<UUID, Budget[]>();
  for (const b of budgets) {
    if (!byCat.has(b.category_id)) byCat.set(b.category_id, []);
    byCat.get(b.category_id)!.push(b);
  }
  for (const list of byCat.values()) {
    list.sort((a, b) => a.period_start.localeCompare(b.period_start));
    let carry = 0;
    let prev: Budget | null = null;
    for (const b of list) {
      const contiguous = prev && addDays(prev.period_end, 1) === b.period_start;
      const rollover = b.rollover_enabled && contiguous ? carry : 0;
      out.set(b.id, rollover);
      const spent = spendingForCategoryTree(transactions, index, b.category_id, rangeOf(b));
      const remaining = b.limit_paise + rollover - spent;
      carry = b.rollover_enabled && !b.is_paused ? Math.max(0, remaining) : 0;
      prev = b;
    }
  }
  return out;
}

export function computeBudgetStatuses(
  budgets: Budget[],
  allBudgetsForRollover: Budget[],
  transactions: Transaction[],
  categories: Category[],
  thresholds?: StateThresholds,
): BudgetStatus[] {
  const index = buildCategoryIndex(categories);
  const rollovers = computeRollovers(allBudgetsForRollover, transactions, index);
  return budgets.map((budget) => {
    const spent = spendingForCategoryTree(transactions, index, budget.category_id, rangeOf(budget));
    const rollover = rollovers.get(budget.id) ?? 0;
    const n = calcBudgetNumbers(budget.limit_paise, spent, rollover);
    return {
      budget,
      category: index.byId.get(budget.category_id),
      limit_paise: budget.limit_paise,
      rollover_paise: rollover,
      spent_paise: spent,
      ...n,
      state: budgetState(n.utilisation, spent, n.effective_limit_paise, thresholds),
    };
  });
}

/** Budgets whose period overlaps the month containing `date`. */
export function budgetsForMonth(budgets: Budget[], date: ISODate): Budget[] {
  const r = monthRange(date);
  return budgets.filter((b) => b.period_start <= r.to && b.period_end >= r.from);
}

export interface BudgetTotals {
  total_limit_paise: number;
  total_spent_paise: number;
  /** Sum of positive remaining amounts */
  total_unused_paise: number;
  total_overspent_paise: number;
  /** Total limit − total spent (can be negative) */
  net_remaining_paise: number;
  within: number;
  approaching: number;
  exceeded: number;
}

export function summariseBudgets(statuses: BudgetStatus[]): BudgetTotals {
  const active = statuses.filter((s) => !s.budget.is_paused);
  let limit = 0;
  let spent = 0;
  let unused = 0;
  let over = 0;
  let within = 0;
  let approaching = 0;
  let exceeded = 0;
  for (const s of active) {
    limit += s.effective_limit_paise;
    spent += s.spent_paise;
    unused += Math.max(0, s.remaining_paise);
    over += s.overspent_paise;
    if (s.state === 'over') exceeded++;
    else if (s.state === 'approaching' || s.state === 'warning' || s.state === 'exhausted') approaching++;
    else within++;
  }
  return {
    total_limit_paise: limit,
    total_spent_paise: spent,
    total_unused_paise: unused,
    total_overspent_paise: over,
    net_remaining_paise: limit - spent,
    within,
    approaching,
    exceeded,
  };
}

// ---------------------------------------------------------------------------
// Daily allowance
// ---------------------------------------------------------------------------

export interface DailyAllowance {
  /** Sum of max(0, remaining) of the included budgets — an exceeded budget contributes 0 */
  remaining_paise: number;
  days_remaining: number;
  /** floor(remaining / days); 0 when nothing remains or the month is over */
  daily_paise: number;
  included_count: number;
  exceeded_count: number;
}

/**
 * Daily allowance = remaining budget ÷ remaining calendar days (today included).
 * Never negative.
 */
export function computeDailyAllowance(statuses: BudgetStatus[], today: ISODate, monthDate: ISODate = today): DailyAllowance {
  const days = daysRemainingInMonth(today, monthDate);
  let remaining = 0;
  let exceeded = 0;
  for (const s of statuses) {
    if (s.remaining_paise > 0) remaining += s.remaining_paise;
    else if (s.spent_paise > s.effective_limit_paise) exceeded++;
  }
  return {
    remaining_paise: remaining,
    days_remaining: days,
    daily_paise: days > 0 ? Math.floor(remaining / days) : 0,
    included_count: statuses.length,
    exceeded_count: exceeded,
  };
}

// ---------------------------------------------------------------------------
// Alerts (threshold crossings)
// ---------------------------------------------------------------------------

/** Pseudo-threshold used to record "spent strictly more than the limit". */
export const OVERSPEND_THRESHOLD = 101;

export interface AlertDecision {
  /** Thresholds to record as fired (so they never fire again this period) */
  record: number[];
  /** The single threshold to notify about (the highest newly crossed), or null */
  notify: number | null;
}

/**
 * Given the configured thresholds, the thresholds already fired for this budget period,
 * and the current numbers, decide which thresholds were newly crossed.
 * If several are crossed at once (one big expense), all are recorded but only the
 * highest is notified, so the user is not spammed.
 */
export function evaluateThresholdCrossings(
  thresholds: number[],
  alreadyFired: Iterable<number>,
  spent: number,
  limit: number,
): AlertDecision {
  const fired = new Set(alreadyFired);
  const util = utilisationPercent(spent, limit);
  const crossed = [...new Set(thresholds)]
    .filter((t) => t > 0 && t <= 100)
    .sort((a, b) => a - b)
    .filter((t) => util >= t && !fired.has(t));
  if (spent > limit && limit > 0 && !fired.has(OVERSPEND_THRESHOLD)) crossed.push(OVERSPEND_THRESHOLD);
  return { record: crossed, notify: crossed.length ? crossed[crossed.length - 1] : null };
}

export function alertCopy(threshold: number, categoryName: string, spent: string, limit: string, over: string) {
  if (threshold === OVERSPEND_THRESHOLD) {
    return { title: `${categoryName}: budget exceeded`, message: `You've spent ${spent} of ${limit} — ${over} over your limit.`, type: 'budget_exceeded' as const };
  }
  if (threshold >= 100) {
    return { title: `${categoryName}: budget exhausted`, message: `You've used your full ${limit} budget.`, type: 'budget_threshold' as const };
  }
  const label = threshold >= 85 ? 'Strong warning' : threshold >= 70 ? 'Approaching limit' : 'Heads up';
  return {
    title: `${categoryName}: ${threshold}% used`,
    message: `${label} — ${spent} of ${limit} spent this period.`,
    type: 'budget_threshold' as const,
  };
}

/**
 * Budgets whose category sits inside another budgeted category (e.g. Coffee under a Food budget)
 * are already covered by the parent's spending. Excluding them keeps totals from double-counting.
 */
export function withoutNestedBudgets(statuses: BudgetStatus[], categories: Category[]): BudgetStatus[] {
  const index = buildCategoryIndex(categories);
  const budgeted = statuses.filter((s) => !s.budget.is_paused).map((s) => s.budget.category_id);
  return statuses.filter((s) => !budgeted.some((other) => other !== s.budget.category_id && index.descendantsOf(other).has(s.budget.category_id)));
}

export function nestedUnder(status: BudgetStatus, statuses: BudgetStatus[], index: CategoryIndex): BudgetStatus | undefined {
  return statuses.find((o) => o.budget.id !== status.budget.id && !o.budget.is_paused && o.budget.category_id !== status.budget.category_id && index.descendantsOf(o.budget.category_id).has(status.budget.category_id));
}
