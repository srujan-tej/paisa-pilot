/**
 * Cloud mode. Every query runs as the signed-in user; Row Level Security in the database
 * guarantees isolation — user_id is never trusted from the client (it defaults to auth.uid()).
 */
import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import type {
  Account,
  AppNotification,
  Budget,
  BudgetAlertEvent,
  Category,
  DateRange,
  ISODate,
  NotificationPreferences,
  Profile,
  RecurringTransaction,
  Transaction,
  TransactionDraft,
  UUID,
} from '@/types/domain';
import { parseRupeesToPaise } from '@/lib/finance/money';
import { filterTransactions, nowIso } from './queryUtils';
import { offlineQueue } from './offlineQueue';
import { isNetworkError, syncStore } from './syncStatus';
import {
  ConflictError,
  type AccountDraft,
  type BalanceRow,
  type BudgetDraft,
  type CategoryDraft,
  type ExportBundle,
  type PagedTransactions,
  type RecurringDraft,
  type Repository,
  type TransactionQuery,
} from './repository';

const TX_COLUMNS =
  'id,account_id,category_id,transaction_type,amount_paise,transaction_date,merchant,description,notes,payment_method,tags,transfer_from_account_id,transfer_to_account_id,transfer_group_id,recurring_id,recurring_occurrence,refund_of_id,version,created_at,updated_at';

const PAGE = 1000; // PostgREST default max rows per request

function friendly(e: PostgrestError | Error | null | undefined): Error {
  if (!e) return new Error('Unknown error');
  const pe = e as PostgrestError;
  switch (pe.code) {
    case '23505':
      return new Error('That already exists (duplicate name or period).');
    case '23503':
      return new Error(/delete|update/i.test(pe.message) ? 'This item is still used elsewhere. Archive it instead.' : 'A linked account or category no longer exists.');
    case '23514':
      return new Error('Some values are not allowed (check the amount, accounts and dates).');
    case '42501':
      return new Error('You do not have permission to do that.');
    case 'PGRST301':
    case '401':
      return new Error('Your session has expired. Please sign in again.');
  }
  return new Error(pe.message || 'Request failed');
}

function check<T>(res: { data: T; error: PostgrestError | null }): T {
  if (res.error) throw friendly(res.error);
  return res.data;
}

function draftToRow(t: TransactionDraft) {
  return {
    id: t.id,
    account_id: t.account_id,
    category_id: t.transaction_type === 'transfer' || t.transaction_type === 'adjustment' ? null : t.category_id,
    transaction_type: t.transaction_type,
    amount_paise: t.amount_paise,
    transaction_date: t.transaction_date,
    merchant: t.merchant || null,
    description: t.description || null,
    notes: t.notes || null,
    payment_method: t.payment_method,
    tags: t.tags,
    transfer_from_account_id: t.transaction_type === 'transfer' ? t.account_id : null,
    transfer_to_account_id: t.transaction_type === 'transfer' ? t.transfer_to_account_id : null,
    transfer_group_id: t.transfer_group_id,
    recurring_id: t.recurring_id,
    recurring_occurrence: t.recurring_occurrence,
    refund_of_id: t.refund_of_id,
  };
}

function pendingToTx(d: TransactionDraft, queuedAt: string): Transaction {
  return { ...d, version: 0, created_at: queuedAt, updated_at: queuedAt, pending: true };
}

const sanitise = (s: string) => s.replace(/[,()*%\\:"']/g, ' ').trim();

export class SupabaseRepository implements Repository {
  readonly mode = 'cloud' as const;
  constructor(
    private sb: SupabaseClient,
    private userId: string,
  ) {}

  // Profile ------------------------------------------------------------------
  async getProfile(): Promise<Profile> {
    let res = await this.sb.from('profiles').select('*').eq('id', this.userId).maybeSingle();
    if (!res.error && !res.data) {
      check(await this.sb.rpc('ensure_profile'));
      res = await this.sb.from('profiles').select('*').eq('id', this.userId).maybeSingle();
    }
    return check(res) as Profile;
  }
  async updateProfile(patch: Partial<Profile>): Promise<Profile> {
    const { id: _id, created_at: _c, updated_at: _u, ...rest } = patch;
    return check(await this.sb.from('profiles').update(rest).eq('id', this.userId).select('*').single()) as Profile;
  }

  // Accounts -----------------------------------------------------------------
  async listAccounts(): Promise<Account[]> {
    return check(await this.sb.from('accounts').select('*').order('sort_order').order('created_at')) as Account[];
  }
  async saveAccount(a: AccountDraft): Promise<Account> {
    const { created_at: _c, updated_at: _u, ...row } = a as Account;
    if (a.id) return check(await this.sb.from('accounts').update(row).eq('id', a.id).select('*').single()) as Account;
    const { id: _id, ...ins } = row;
    return check(await this.sb.from('accounts').insert(ins).select('*').single()) as Account;
  }
  async deleteAccount(id: UUID) {
    check(await this.sb.from('accounts').delete().eq('id', id));
  }
  async accountUsage(id: UUID) {
    const res = await this.sb.from('transactions').select('id', { count: 'exact', head: true }).or(`account_id.eq.${id},transfer_to_account_id.eq.${id}`);
    if (res.error) throw friendly(res.error);
    return { transactions: res.count ?? 0 };
  }
  async getBalances(): Promise<BalanceRow[]> {
    return check(await this.sb.from('account_balances').select('account_id,balance_paise,net_value_paise,is_liability')) as BalanceRow[];
  }

  // Categories ---------------------------------------------------------------
  async listCategories(): Promise<Category[]> {
    return check(await this.sb.from('categories').select('*').order('sort_order').order('name')) as Category[];
  }
  async saveCategory(c: CategoryDraft): Promise<Category> {
    const { created_at: _c, updated_at: _u, is_system: _s, ...row } = c as Category;
    if (c.id) return check(await this.sb.from('categories').update(row).eq('id', c.id).select('*').single()) as Category;
    const { id: _id, ...ins } = row;
    return check(await this.sb.from('categories').insert(ins).select('*').single()) as Category;
  }
  async deleteCategory(id: UUID) {
    check(await this.sb.from('categories').delete().eq('id', id));
  }
  async categoryUsage(id: UUID) {
    const [t, b, c] = await Promise.all([
      this.sb.from('transactions').select('id', { count: 'exact', head: true }).eq('category_id', id),
      this.sb.from('budgets').select('id', { count: 'exact', head: true }).eq('category_id', id),
      this.sb.from('categories').select('id', { count: 'exact', head: true }).eq('parent_category_id', id),
    ]);
    for (const r of [t, b, c]) if (r.error) throw friendly(r.error);
    return { transactions: t.count ?? 0, budgets: b.count ?? 0, children: c.count ?? 0 };
  }
  async reorderCategories(updates: { id: UUID; sort_order: number }[]) {
    await Promise.all(updates.map((u) => this.sb.from('categories').update({ sort_order: u.sort_order }).eq('id', u.id).then(check)));
  }
  async seedStarterCategories(groups: string[] | null) {
    return check(await this.sb.rpc('seed_starter_categories', { p_groups: groups })) as number;
  }

  // Transactions -------------------------------------------------------------
  private async pending(): Promise<Transaction[]> {
    return (await offlineQueue.list(this.userId)).map((q) => pendingToTx(q.draft, q.queuedAt));
  }

  async listTransactionsInRange(range: DateRange): Promise<Transaction[]> {
    const out: Transaction[] = [];
    for (let from = 0; ; from += PAGE) {
      const rows = check(
        await this.sb
          .from('transactions')
          .select(TX_COLUMNS)
          .gte('transaction_date', range.from)
          .lte('transaction_date', range.to)
          .order('transaction_date')
          .order('id')
          .range(from, from + PAGE - 1),
      ) as unknown as Transaction[];
      out.push(...rows);
      if (rows.length < PAGE) break;
    }
    const pend = (await this.pending()).filter((p) => p.transaction_date >= range.from && p.transaction_date <= range.to && !out.some((t) => t.id === p.id));
    return [...out, ...pend];
  }

  async queryTransactions(q: TransactionQuery): Promise<PagedTransactions> {
    let query = this.sb.from('transactions').select(TX_COLUMNS, { count: 'exact' });
    if (q.from) query = query.gte('transaction_date', q.from);
    if (q.to) query = query.lte('transaction_date', q.to);
    if (q.categoryIds?.length) query = query.in('category_id', q.categoryIds);
    if (q.accountId) query = query.or(`account_id.eq.${q.accountId},transfer_to_account_id.eq.${q.accountId}`);
    if (q.types?.length) query = query.in('transaction_type', q.types);
    if (q.minPaise != null) query = query.gte('amount_paise', q.minPaise);
    if (q.maxPaise != null) query = query.lte('amount_paise', q.maxPaise);
    const s = q.search ? sanitise(q.search.toLowerCase()) : '';
    if (s) {
      const term = s.replace(/[{}]/g, '');
      const parts = [`search_text.ilike."*${term}*"`, `tags.cs.{"${term}"}`];
      const [cats, accs] = await Promise.all([
        this.sb.from('categories').select('id').ilike('name', `%${s}%`).limit(50),
        this.sb.from('accounts').select('id').ilike('name', `%${s}%`).limit(20),
      ]);
      const catIds = (cats.data ?? []).map((c) => c.id);
      const accIds = (accs.data ?? []).map((a) => a.id);
      if (catIds.length) parts.push(`category_id.in.(${catIds.join(',')})`);
      if (accIds.length) parts.push(`account_id.in.(${accIds.join(',')})`, `transfer_to_account_id.in.(${accIds.join(',')})`);
      const amt = parseRupeesToPaise(s);
      if (amt !== null && amt > 0) parts.push(`amount_paise.eq.${amt}`);
      query = query.or(parts.join(','));
    }
    const sort = q.sort ?? 'date_desc';
    if (sort.startsWith('date')) {
      query = query.order('transaction_date', { ascending: sort === 'date_asc' }).order('created_at', { ascending: sort === 'date_asc' });
    } else {
      query = query.order('amount_paise', { ascending: sort === 'amount_asc' }).order('transaction_date', { ascending: false });
    }
    const res = await query.range(q.page * q.pageSize, (q.page + 1) * q.pageSize - 1);
    if (res.error) throw friendly(res.error);
    let rows = (res.data ?? []) as unknown as Transaction[];
    let total = res.count ?? rows.length;
    if (q.page === 0) {
      const pend = await this.pending();
      if (pend.length) {
        const [cats, accs] = await Promise.all([this.listCategories(), this.listAccounts()]);
        const matching = filterTransactions(pend, q, cats, accs);
        rows = [...matching, ...rows];
        total += matching.length;
      }
    }
    return { rows, total };
  }

  async getTransaction(id: UUID) {
    const res = await this.sb.from('transactions').select(TX_COLUMNS).eq('id', id).maybeSingle();
    if (res.error) throw friendly(res.error);
    if (res.data) return res.data as unknown as Transaction;
    const p = (await this.pending()).find((t) => t.id === id);
    return p ?? null;
  }

  async createTransaction(draft: TransactionDraft): Promise<Transaction> {
    const queue = async () => {
      const item = await offlineQueue.add(this.userId, draft);
      syncStore.set({ phase: 'offline', pending: await offlineQueue.count(this.userId) });
      return pendingToTx(item.draft, item.queuedAt);
    };
    if (typeof navigator !== 'undefined' && !navigator.onLine && offlineQueue.available()) return queue();
    try {
      const res = await this.sb.from('transactions').upsert(draftToRow(draft), { onConflict: 'id', ignoreDuplicates: true }).select(TX_COLUMNS);
      if (res.error) throw res.error;
      const row = (res.data as unknown as Transaction[])[0] ?? (await this.getTransaction(draft.id));
      if (!row) throw new Error('Saved, but could not reload the transaction.');
      return row;
    } catch (e) {
      if (isNetworkError(e) && offlineQueue.available()) return queue();
      throw friendly(e as PostgrestError);
    }
  }

  async updateTransaction(draft: TransactionDraft, expectedVersion: number): Promise<Transaction> {
    const queued = (await offlineQueue.list(this.userId)).find((q) => q.id === draft.id);
    if (queued) {
      // Still offline-only: just replace the queued draft.
      await offlineQueue.update({ ...queued, draft });
      return pendingToTx(draft, queued.queuedAt);
    }
    const { id, ...row } = draftToRow(draft);
    const res = await this.sb.from('transactions').update(row).eq('id', id).eq('version', expectedVersion).select(TX_COLUMNS);
    if (res.error) throw friendly(res.error);
    const updated = (res.data as unknown as Transaction[])[0];
    if (!updated) {
      const exists = await this.getTransaction(id);
      if (!exists) throw new Error('This transaction was deleted on another device.');
      throw new ConflictError();
    }
    return updated;
  }

  async deleteTransaction(id: UUID) {
    const queued = (await offlineQueue.list(this.userId)).find((q) => q.id === id);
    if (queued) {
      await offlineQueue.remove(id);
      syncStore.set({ pending: await offlineQueue.count(this.userId) });
      return;
    }
    check(await this.sb.from('transactions').delete().eq('id', id));
  }

  async bulkCreateTransactions(ts: TransactionDraft[]): Promise<number> {
    let n = 0;
    for (let i = 0; i < ts.length; i += 500) {
      const chunk = ts.slice(i, i + 500).map(draftToRow);
      const res = await this.sb.from('transactions').upsert(chunk, { onConflict: 'id', ignoreDuplicates: true }).select('id');
      n += check(res)?.length ?? 0;
    }
    return n;
  }

  /** Replay queued offline transactions. Safe to call repeatedly. */
  async flushQueue(): Promise<{ synced: number; failed: number }> {
    const items = await offlineQueue.list(this.userId);
    if (!items.length) {
      syncStore.set({ phase: 'synced', pending: 0, lastError: null, lastSyncedAt: nowIso() });
      return { synced: 0, failed: 0 };
    }
    syncStore.set({ phase: 'syncing', pending: items.length });
    let synced = 0;
    let failed = 0;
    for (const item of items) {
      const res = await this.sb.from('transactions').upsert(draftToRow(item.draft), { onConflict: 'id', ignoreDuplicates: true });
      if (!res.error) {
        await offlineQueue.remove(item.id);
        synced++;
      } else if (isNetworkError(res.error)) {
        syncStore.set({ phase: 'offline', pending: await offlineQueue.count(this.userId) });
        return { synced, failed };
      } else {
        failed++;
        await offlineQueue.update({ ...item, attempts: item.attempts + 1, lastError: friendly(res.error).message });
      }
    }
    const left = await offlineQueue.count(this.userId);
    syncStore.set({
      phase: failed ? 'error' : 'synced',
      pending: left,
      lastError: failed ? `${failed} offline transaction(s) could not be saved. Open the sync menu to review.` : null,
      lastSyncedAt: nowIso(),
    });
    return { synced, failed };
  }

  // Budgets ------------------------------------------------------------------
  async listBudgets(range?: DateRange): Promise<Budget[]> {
    let q = this.sb.from('budgets').select('*');
    if (range) q = q.lte('period_start', range.to).gte('period_end', range.from);
    return check(await q.order('period_start')) as Budget[];
  }
  async saveBudget(b: BudgetDraft): Promise<Budget> {
    const { created_at: _c, updated_at: _u, ...row } = b as Budget;
    if (b.id) return check(await this.sb.from('budgets').update(row).eq('id', b.id).select('*').single()) as Budget;
    const { id: _id, ...ins } = row;
    return check(await this.sb.from('budgets').insert(ins).select('*').single()) as Budget;
  }
  async saveBudgets(bs: BudgetDraft[]): Promise<number> {
    if (!bs.length) return 0;
    const rows = bs.map(({ id: _id, ...r }) => r);
    const res = await this.sb.from('budgets').upsert(rows, { onConflict: 'user_id,category_id,period_start', ignoreDuplicates: true }).select('id');
    return check(res)?.length ?? 0;
  }
  async deleteBudget(id: UUID) {
    check(await this.sb.from('budgets').delete().eq('id', id));
  }

  // Recurring ----------------------------------------------------------------
  async listRecurring(): Promise<RecurringTransaction[]> {
    return check(await this.sb.from('recurring_transactions').select('*').order('next_due_date')) as RecurringTransaction[];
  }
  async saveRecurring(r: RecurringDraft): Promise<RecurringTransaction> {
    const { created_at: _c, updated_at: _u, ...row } = r as RecurringTransaction;
    if (r.id) return check(await this.sb.from('recurring_transactions').update(row).eq('id', r.id).select('*').single()) as RecurringTransaction;
    const { id: _id, ...ins } = row;
    return check(await this.sb.from('recurring_transactions').insert(ins).select('*').single()) as RecurringTransaction;
  }
  async deleteRecurring(id: UUID) {
    check(await this.sb.from('recurring_transactions').delete().eq('id', id));
  }
  async postRecurring(id: UUID, due: ISODate, skip = false) {
    return check(await this.sb.rpc('post_recurring', { p_recurring_id: id, p_due: due, p_skip: skip })) as UUID | null;
  }

  // Notifications ------------------------------------------------------------
  async getNotificationPrefs(): Promise<NotificationPreferences> {
    let res = await this.sb.from('notification_preferences').select('*').maybeSingle();
    if (!res.error && !res.data) {
      check(await this.sb.rpc('ensure_profile'));
      res = await this.sb.from('notification_preferences').select('*').maybeSingle();
    }
    return check(res) as NotificationPreferences;
  }
  async updateNotificationPrefs(patch: Partial<NotificationPreferences>) {
    const { id: _id, created_at: _c, updated_at: _u, ...rest } = patch;
    return check(await this.sb.from('notification_preferences').update(rest).eq('user_id', this.userId).select('*').single()) as NotificationPreferences;
  }
  async listNotifications(limit = 100): Promise<AppNotification[]> {
    return check(await this.sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(limit)) as AppNotification[];
  }
  async markNotificationsRead(ids: UUID[] | 'all') {
    let q = this.sb.from('notifications').update({ is_read: true }).eq('is_read', false);
    if (ids !== 'all') q = q.in('id', ids);
    check(await q);
  }
  async deleteNotification(id: UUID) {
    check(await this.sb.from('notifications').delete().eq('id', id));
  }
  async listAlertEvents(): Promise<BudgetAlertEvent[]> {
    return check(await this.sb.from('budget_alert_events').select('id,budget_id,threshold_percentage,triggered_at').order('triggered_at', { ascending: false }).limit(500)) as BudgetAlertEvent[];
  }

  // Bulk ---------------------------------------------------------------------
  async exportAll(): Promise<ExportBundle> {
    const [accounts, categories, budgets, recurring] = await Promise.all([this.listAccounts(), this.listCategories(), this.listBudgets(), this.listRecurring()]);
    const transactions = await this.listTransactionsInRange({ from: '1970-01-01', to: '2200-12-31' });
    return { accounts, categories, transactions: transactions.filter((t) => !t.pending), budgets, recurring };
  }
  async deleteAllData() {
    check(await this.sb.rpc('delete_my_data'));
  }
}
