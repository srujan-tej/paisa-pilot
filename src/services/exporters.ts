/** CSV exports for backups and reports. Amounts are written in rupees with 2 decimals. */
import type { Account, Budget, Category, RecurringTransaction, Transaction } from '@/types/domain';
import { ACCOUNT_TYPE_LABELS } from '@/types/domain';
import { buildCategoryIndex } from '@/lib/finance/ledger';
import { paiseToCsvAmount, toCsv } from '@/lib/finance/csv';

export function transactionsCsv(txs: Transaction[], categories: Category[], accounts: Account[]) {
  const idx = buildCategoryIndex(categories);
  const acc = new Map(accounts.map((a) => [a.id, a.name]));
  const rows = txs.map((t) => {
    const cat = t.category_id ? idx.byId.get(t.category_id) : undefined;
    const parent = cat?.parent_category_id ? idx.byId.get(cat.parent_category_id) : undefined;
    return {
      id: t.id,
      date: t.transaction_date,
      type: t.transaction_type,
      amount: paiseToCsvAmount(t.amount_paise),
      category: parent ? parent.name : cat?.name ?? '',
      subcategory: parent ? cat?.name ?? '' : '',
      account: acc.get(t.account_id) ?? '',
      to_account: t.transfer_to_account_id ? acc.get(t.transfer_to_account_id) ?? '' : '',
      merchant: t.merchant ?? '',
      description: t.description ?? '',
      notes: t.notes ?? '',
      payment_method: t.payment_method ?? '',
      tags: t.tags.join('; '),
      created_at: t.created_at,
    };
  });
  return toCsv(rows, ['id', 'date', 'type', 'amount', 'category', 'subcategory', 'account', 'to_account', 'merchant', 'description', 'notes', 'payment_method', 'tags', 'created_at']);
}

export function categoriesCsv(categories: Category[]) {
  const idx = buildCategoryIndex(categories);
  return toCsv(
    categories.map((c) => ({
      id: c.id, name: c.name, parent: c.parent_category_id ? idx.byId.get(c.parent_category_id)?.name ?? '' : '', type: c.category_type,
      icon: c.icon, color: c.color, archived: c.is_archived, sort_order: c.sort_order,
    })),
  );
}

export function accountsCsv(accounts: Account[], balances?: Map<string, { balance_paise: number }>) {
  return toCsv(
    accounts.map((a) => ({
      id: a.id, name: a.name, type: ACCOUNT_TYPE_LABELS[a.account_type], opening_balance: paiseToCsvAmount(a.opening_balance_paise),
      current_balance: balances?.get(a.id) ? paiseToCsvAmount(balances.get(a.id)!.balance_paise) : '', currency: a.currency,
      include_in_net_worth: a.include_in_net_worth, active: a.is_active, description: a.description ?? '',
    })),
  );
}

export function budgetsCsv(budgets: Budget[], categories: Category[]) {
  const idx = buildCategoryIndex(categories);
  return toCsv(
    budgets.map((b) => ({
      id: b.id, category: idx.pathOf(b.category_id), period_start: b.period_start, period_end: b.period_end, limit: paiseToCsvAmount(b.limit_paise),
      rollover: b.rollover_enabled, paused: b.is_paused,
    })),
  );
}

export function recurringCsv(recurring: RecurringTransaction[], categories: Category[], accounts: Account[]) {
  const idx = buildCategoryIndex(categories);
  const acc = new Map(accounts.map((a) => [a.id, a.name]));
  return toCsv(
    recurring.map((r) => ({
      id: r.id, description: r.description, type: r.transaction_type, amount: paiseToCsvAmount(r.amount_paise), category: idx.pathOf(r.category_id),
      account: acc.get(r.account_id) ?? '', frequency: r.frequency, every: r.interval_count, next_due_date: r.next_due_date, auto_create: r.auto_create, active: r.is_active,
    })),
  );
}
