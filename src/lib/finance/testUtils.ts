import type { Account, Budget, Category, Transaction } from '@/types/domain';

let n = 0;
const id = (p: string) => `${p}-${++n}`;
const ts = '2026-01-01T00:00:00Z';

export function account(p: Partial<Account> = {}): Account {
  return {
    id: id('acc'), name: 'Bank', account_type: 'bank', opening_balance_paise: 0, currency: 'INR', description: null,
    include_in_net_worth: true, is_active: true, sort_order: 0, created_at: ts, updated_at: ts, ...p,
  };
}

export function category(p: Partial<Category> = {}): Category {
  return {
    id: id('cat'), name: 'Cat', parent_category_id: null, icon: 'tag', color: '#000', category_type: 'expense',
    is_system: false, is_archived: false, sort_order: 0, created_at: ts, updated_at: ts, ...p,
  };
}

export function tx(p: Partial<Transaction> & Pick<Transaction, 'transaction_type' | 'amount_paise' | 'account_id'>): Transaction {
  return {
    id: id('tx'), category_id: null, transaction_date: '2026-03-15', merchant: null, description: null, notes: null,
    payment_method: null, tags: [], transfer_from_account_id: null, transfer_to_account_id: null, transfer_group_id: null,
    recurring_id: null, recurring_occurrence: null, refund_of_id: null, version: 1, created_at: ts, updated_at: ts, ...p,
  };
}

export function budget(p: Partial<Budget> & Pick<Budget, 'category_id' | 'limit_paise'>): Budget {
  return {
    id: id('bud'), period_start: '2026-03-01', period_end: '2026-03-31', rollover_enabled: false, is_paused: false,
    created_at: ts, updated_at: ts, ...p,
  };
}
