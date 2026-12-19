/**
 * Accounting rules — the single source of truth for how a transaction affects
 * account balances and income/expense totals.
 *
 *  - income      : +amount to its account; counted as income
 *  - expense     : -amount from its account; counted as expense
 *  - refund      : +amount to its account; reduces expense (in its category)
 *  - transfer    : -amount from source, +amount to destination; NOT income/expense.
 *                  A credit-card bill payment is a transfer bank -> card.
 *  - adjustment  : signed change to an account's net value; NOT income/expense.
 *
 * "Net value" is the asset-signed balance: for a credit card it is minus the amount owed.
 * A purchase on a credit card is an `expense` whose account is the card: net value
 * drops (amount owed rises) and the expense is counted once. Paying the card is a
 * transfer, so it is never counted as a second expense.
 */
import type { Account, Category, DateRange, Transaction, UUID } from '@/types/domain';
import { isLiability } from '@/types/domain';
import { inRange } from './dates';

type Tx = Pick<
  Transaction,
  'transaction_type' | 'amount_paise' | 'account_id' | 'transfer_to_account_id' | 'transfer_from_account_id' | 'category_id' | 'transaction_date'
>;

/** Change to each account's net value caused by one transaction. */
export function netValueEffects(tx: Tx): Array<[UUID, number]> {
  const a = tx.amount_paise;
  switch (tx.transaction_type) {
    case 'income':
    case 'refund':
      return [[tx.account_id, a]];
    case 'expense':
      return [[tx.account_id, -a]];
    case 'adjustment':
      return [[tx.account_id, a]];
    case 'transfer': {
      const from = tx.transfer_from_account_id ?? tx.account_id;
      const to = tx.transfer_to_account_id;
      if (!to || to === from) return [];
      return [
        [from, -a],
        [to, a],
      ];
    }
  }
}

export interface AccountBalance {
  account_id: UUID;
  /** Asset-signed value (liabilities negative). Used for net worth. */
  net_value_paise: number;
  /** Natural display balance: money held (assets) or amount owed (liabilities). */
  balance_paise: number;
  is_liability: boolean;
}

/** Opening balance expressed as asset-signed net value. */
export function openingNetValue(acc: Pick<Account, 'account_type' | 'opening_balance_paise'>) {
  return isLiability(acc.account_type) ? -acc.opening_balance_paise : acc.opening_balance_paise;
}

export function computeAccountBalances(
  accounts: Account[],
  transactions: Tx[],
  upTo?: string, // inclusive date; balances as of end of that day
): Map<UUID, AccountBalance> {
  const net = new Map<UUID, number>();
  for (const acc of accounts) net.set(acc.id, openingNetValue(acc));
  for (const tx of transactions) {
    if (upTo && tx.transaction_date > upTo) continue;
    for (const [id, delta] of netValueEffects(tx)) {
      if (net.has(id)) net.set(id, net.get(id)! + delta);
    }
  }
  const out = new Map<UUID, AccountBalance>();
  for (const acc of accounts) {
    const nv = net.get(acc.id)!;
    const liab = isLiability(acc.account_type);
    out.set(acc.id, {
      account_id: acc.id,
      net_value_paise: nv,
      balance_paise: liab ? 0 - nv : nv,
      is_liability: liab,
    });
  }
  return out;
}

/**
 * Balances as of the end of `date`, derived from current balances by undoing every
 * transaction dated after `date`. `laterTransactions` must contain all transactions after `date`.
 */
export function rewindBalances(
  accounts: Account[],
  current: Map<UUID, AccountBalance>,
  laterTransactions: Tx[],
  date: string,
): Map<UUID, AccountBalance> {
  const net = new Map<UUID, number>();
  for (const a of accounts) net.set(a.id, current.get(a.id)?.net_value_paise ?? openingNetValue(a));
  for (const tx of laterTransactions) {
    if (tx.transaction_date <= date) continue;
    for (const [id, delta] of netValueEffects(tx)) if (net.has(id)) net.set(id, net.get(id)! - delta);
  }
  const out = new Map<UUID, AccountBalance>();
  for (const a of accounts) {
    const nv = net.get(a.id)!;
    const liab = isLiability(a.account_type);
    out.set(a.id, { account_id: a.id, net_value_paise: nv, balance_paise: liab ? 0 - nv : nv, is_liability: liab });
  }
  return out;
}

export interface NetWorth {
  assets_paise: number;
  liabilities_paise: number;
  net_worth_paise: number;
  /** Sum of asset balances only ("money I have"). */
  total_balance_paise: number;
}

export function computeNetWorth(accounts: Account[], balances: Map<UUID, AccountBalance>): NetWorth {
  let assets = 0;
  let liabilities = 0;
  for (const acc of accounts) {
    if (!acc.include_in_net_worth) continue;
    const b = balances.get(acc.id);
    if (!b) continue;
    if (b.is_liability) liabilities += b.balance_paise;
    else assets += b.balance_paise;
  }
  return {
    assets_paise: assets,
    liabilities_paise: liabilities,
    net_worth_paise: assets - liabilities,
    total_balance_paise: assets,
  };
}

/** Expense contribution of a transaction (refunds negative). 0 for anything else. */
export function expenseContribution(tx: Pick<Tx, 'transaction_type' | 'amount_paise'>): number {
  if (tx.transaction_type === 'expense') return tx.amount_paise;
  if (tx.transaction_type === 'refund') return -tx.amount_paise;
  return 0;
}

export function incomeContribution(tx: Pick<Tx, 'transaction_type' | 'amount_paise'>): number {
  return tx.transaction_type === 'income' ? tx.amount_paise : 0;
}

export interface PeriodTotals {
  income_paise: number;
  /** Gross expenses minus refunds */
  expenses_paise: number;
  gross_expenses_paise: number;
  refunds_paise: number;
  net_savings_paise: number;
  /** null when income is 0 */
  savings_rate: number | null;
  transfers_paise: number;
  transaction_count: number;
}

/**
 * Income = income transactions in range.
 * Expenses = expense transactions in range minus refunds in range.
 * Net savings = income − expenses. Savings rate = net savings / income × 100 (null if no income).
 * Transfers and adjustments never count.
 */
export function computePeriodTotals(transactions: Tx[], range?: DateRange): PeriodTotals {
  let income = 0;
  let gross = 0;
  let refunds = 0;
  let transfers = 0;
  let count = 0;
  for (const tx of transactions) {
    if (range && !inRange(tx.transaction_date, range)) continue;
    count++;
    switch (tx.transaction_type) {
      case 'income':
        income += tx.amount_paise;
        break;
      case 'expense':
        gross += tx.amount_paise;
        break;
      case 'refund':
        refunds += tx.amount_paise;
        break;
      case 'transfer':
        transfers += tx.amount_paise;
        break;
    }
  }
  const expenses = gross - refunds;
  const net = income - expenses;
  return {
    income_paise: income,
    expenses_paise: expenses,
    gross_expenses_paise: gross,
    refunds_paise: refunds,
    net_savings_paise: net,
    savings_rate: income === 0 ? null : Math.round((net * 1000) / income) / 10,
    transfers_paise: transfers,
    transaction_count: count,
  };
}

// ---------------------------------------------------------------------------
// Category hierarchy
// ---------------------------------------------------------------------------

export interface CategoryIndex {
  byId: Map<UUID, Category>;
  children: Map<UUID | null, Category[]>;
  /** Top-level ancestor for each category id */
  rootOf: (id: UUID | null) => UUID | null;
  /** The category and all its descendants */
  descendantsOf: (id: UUID) => Set<UUID>;
  pathOf: (id: UUID | null) => string;
}

export function buildCategoryIndex(categories: Category[]): CategoryIndex {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const children = new Map<UUID | null, Category[]>();
  for (const c of categories) {
    const key = c.parent_category_id && byId.has(c.parent_category_id) ? c.parent_category_id : null;
    if (!children.has(key)) children.set(key, []);
    children.get(key)!.push(c);
  }
  for (const list of children.values()) list.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
  const rootCache = new Map<UUID, UUID>();
  const rootOf = (id: UUID | null): UUID | null => {
    if (!id) return null;
    if (rootCache.has(id)) return rootCache.get(id)!;
    let cur = byId.get(id);
    const seen = new Set<UUID>();
    while (cur && cur.parent_category_id && byId.has(cur.parent_category_id) && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = byId.get(cur.parent_category_id);
    }
    const root = cur?.id ?? id;
    rootCache.set(id, root);
    return root;
  };
  const descCache = new Map<UUID, Set<UUID>>();
  const descendantsOf = (id: UUID): Set<UUID> => {
    if (descCache.has(id)) return descCache.get(id)!;
    const out = new Set<UUID>([id]);
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const ch of children.get(cur) ?? []) {
        if (!out.has(ch.id)) {
          out.add(ch.id);
          stack.push(ch.id);
        }
      }
    }
    descCache.set(id, out);
    return out;
  };
  const pathOf = (id: UUID | null) => {
    if (!id) return 'Uncategorised';
    const c = byId.get(id);
    if (!c) return 'Unknown category';
    const p = c.parent_category_id ? byId.get(c.parent_category_id) : undefined;
    return p ? `${p.name} › ${c.name}` : c.name;
  };
  return { byId, children, rootOf, descendantsOf, pathOf };
}

/** Net spending (expenses − refunds) keyed by the transaction's own category id. Each transaction counted exactly once. */
export function spendingByCategory(transactions: Tx[], range?: DateRange): Map<UUID | null, number> {
  const out = new Map<UUID | null, number>();
  for (const tx of transactions) {
    if (range && !inRange(tx.transaction_date, range)) continue;
    const c = expenseContribution(tx);
    if (c === 0) continue;
    out.set(tx.category_id, (out.get(tx.category_id) ?? 0) + c);
  }
  return out;
}

/** Spending rolled up to top-level categories. Totals equal the sum of the leaves (no double-counting). */
export function spendingByRootCategory(
  transactions: Tx[],
  index: CategoryIndex,
  range?: DateRange,
): Map<UUID | null, number> {
  const out = new Map<UUID | null, number>();
  for (const [catId, v] of spendingByCategory(transactions, range)) {
    const root = index.rootOf(catId);
    out.set(root, (out.get(root) ?? 0) + v);
  }
  return out;
}

/** Spending for a category including all its subcategories. */
export function spendingForCategoryTree(
  transactions: Tx[],
  index: CategoryIndex,
  categoryId: UUID,
  range?: DateRange,
): number {
  const ids = index.descendantsOf(categoryId);
  let total = 0;
  for (const tx of transactions) {
    if (range && !inRange(tx.transaction_date, range)) continue;
    if (tx.category_id && ids.has(tx.category_id)) total += expenseContribution(tx);
  }
  return total;
}
