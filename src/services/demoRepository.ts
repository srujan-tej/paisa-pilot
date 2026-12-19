/**
 * Demo mode: everything lives in this browser's localStorage, isolated from any cloud data.
 */
import type {
  Account,
  AppNotification,
  Budget,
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
import { buildCategoryIndex, computeAccountBalances } from '@/lib/finance/ledger';
import { advanceDueDate } from '@/lib/finance/recurring';
import { evaluateAlerts } from './alertEngine';
import { buildCategories, generateDemoState, type DemoState } from './demoData';
import { filterTransactions, nowIso, paginate, uuid } from './queryUtils';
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

const KEY = 'paisa-pilot-demo-v1';

const delay = () => new Promise((r) => setTimeout(r, 40));

export function resetDemoData() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export class DemoRepository implements Repository {
  readonly mode = 'demo' as const;
  private state: DemoState;

  constructor() {
    this.state = this.load();
  }

  private load(): DemoState {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DemoState;
        if (parsed.version === 1) return parsed;
      }
    } catch {
      /* corrupted — regenerate */
    }
    const s = generateDemoState();
    this.persist(s);
    return s;
  }

  private persist(s = this.state) {
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* storage full / private mode: keep in memory */
    }
  }

  private commit() {
    this.persist();
  }

  private runAlerts(dates: ISODate[]) {
    const { events, notifications } = evaluateAlerts(this.state, dates);
    this.state.alertEvents.push(...events);
    this.state.notifications.unshift(...notifications);
  }

  // Profile ------------------------------------------------------------------
  async getProfile(): Promise<Profile> {
    return { ...this.state.profile };
  }
  async updateProfile(patch: Partial<Profile>): Promise<Profile> {
    this.state.profile = { ...this.state.profile, ...patch, updated_at: nowIso() };
    this.commit();
    return { ...this.state.profile };
  }

  // Accounts -----------------------------------------------------------------
  async listAccounts(): Promise<Account[]> {
    await delay();
    return [...this.state.accounts].sort((a, b) => a.sort_order - b.sort_order);
  }
  async saveAccount(a: AccountDraft): Promise<Account> {
    const ts = nowIso();
    const dup = this.state.accounts.find((x) => x.is_active && x.id !== a.id && x.name.trim().toLowerCase() === a.name.trim().toLowerCase());
    if (dup && a.is_active) throw new Error('An active account with this name already exists.');
    if (a.id) {
      const i = this.state.accounts.findIndex((x) => x.id === a.id);
      if (i < 0) throw new Error('Account not found');
      this.state.accounts[i] = { ...this.state.accounts[i], ...a, id: a.id, updated_at: ts };
      this.commit();
      return this.state.accounts[i];
    }
    const acc: Account = { ...a, id: uuid(), created_at: ts, updated_at: ts };
    this.state.accounts.push(acc);
    this.commit();
    return acc;
  }
  async deleteAccount(id: UUID): Promise<void> {
    if ((await this.accountUsage(id)).transactions > 0) throw new Error('This account has transactions. Archive it instead.');
    this.state.accounts = this.state.accounts.filter((a) => a.id !== id);
    this.state.recurring = this.state.recurring.filter((r) => r.account_id !== id);
    if (this.state.profile.default_account_id === id) this.state.profile.default_account_id = null;
    this.commit();
  }
  async accountUsage(id: UUID) {
    return { transactions: this.state.transactions.filter((t) => t.account_id === id || t.transfer_to_account_id === id).length };
  }
  async getBalances(): Promise<BalanceRow[]> {
    const map = computeAccountBalances(this.state.accounts, this.state.transactions);
    return [...map.values()];
  }

  // Categories ---------------------------------------------------------------
  async listCategories(): Promise<Category[]> {
    await delay();
    return [...this.state.categories];
  }
  async saveCategory(c: CategoryDraft): Promise<Category> {
    const ts = nowIso();
    const siblings = this.state.categories.filter((x) => (x.parent_category_id ?? null) === (c.parent_category_id ?? null) && x.id !== c.id);
    if (siblings.some((x) => x.name.trim().toLowerCase() === c.name.trim().toLowerCase())) throw new Error('A category with this name already exists here.');
    if (c.parent_category_id) {
      if (c.parent_category_id === c.id) throw new Error('A category cannot be its own parent.');
      const idx = buildCategoryIndex(this.state.categories);
      if (c.id && idx.descendantsOf(c.id).has(c.parent_category_id)) throw new Error('A category cannot be moved under its own subcategory.');
    }
    if (c.id) {
      const i = this.state.categories.findIndex((x) => x.id === c.id);
      if (i < 0) throw new Error('Category not found');
      this.state.categories[i] = { ...this.state.categories[i], ...c, id: c.id, updated_at: ts };
      this.commit();
      return this.state.categories[i];
    }
    const cat: Category = { ...c, id: uuid(), is_system: false, created_at: ts, updated_at: ts };
    this.state.categories.push(cat);
    this.commit();
    return cat;
  }
  async categoryUsage(id: UUID) {
    return {
      transactions: this.state.transactions.filter((t) => t.category_id === id).length,
      budgets: this.state.budgets.filter((b) => b.category_id === id).length,
      children: this.state.categories.filter((c) => c.parent_category_id === id).length,
    };
  }
  async deleteCategory(id: UUID): Promise<void> {
    const u = await this.categoryUsage(id);
    if (u.transactions || u.budgets || u.children) throw new Error('This category is in use. Archive it instead to keep your history intact.');
    this.state.categories = this.state.categories.filter((c) => c.id !== id);
    this.commit();
  }
  async reorderCategories(updates: { id: UUID; sort_order: number }[]): Promise<void> {
    for (const u of updates) {
      const c = this.state.categories.find((x) => x.id === u.id);
      if (c) c.sort_order = u.sort_order;
    }
    this.commit();
  }
  async seedStarterCategories(groups: string[] | null): Promise<number> {
    const existing = new Set(this.state.categories.map((c) => `${c.parent_category_id ? 'c' : 'p'}:${c.name.toLowerCase()}`));
    const fresh = buildCategories(groups).filter((c) => !existing.has(`${c.parent_category_id ? 'c' : 'p'}:${c.name.toLowerCase()}`));
    this.state.categories.push(...fresh);
    this.commit();
    return fresh.length;
  }

  // Transactions -------------------------------------------------------------
  async listTransactionsInRange(range: DateRange): Promise<Transaction[]> {
    await delay();
    return this.state.transactions.filter((t) => t.transaction_date >= range.from && t.transaction_date <= range.to);
  }
  async queryTransactions(q: TransactionQuery): Promise<PagedTransactions> {
    await delay();
    return paginate(filterTransactions(this.state.transactions, q, this.state.categories, this.state.accounts), q.page, q.pageSize);
  }
  async getTransaction(id: UUID) {
    return this.state.transactions.find((t) => t.id === id) ?? null;
  }
  private validate(t: TransactionDraft) {
    const accIds = new Set(this.state.accounts.map((a) => a.id));
    if (!accIds.has(t.account_id)) throw new Error('Choose a valid account.');
    if (t.transaction_type === 'transfer') {
      if (!t.transfer_to_account_id || !accIds.has(t.transfer_to_account_id)) throw new Error('Choose a destination account.');
      if (t.transfer_to_account_id === t.account_id) throw new Error('Choose two different accounts.');
    }
    if (t.transaction_type === 'adjustment' ? t.amount_paise === 0 : t.amount_paise <= 0) throw new Error('Amount must be greater than zero.');
  }
  private normalise(t: TransactionDraft): TransactionDraft {
    return t.transaction_type === 'transfer'
      ? { ...t, category_id: null, transfer_from_account_id: t.account_id }
      : { ...t, transfer_from_account_id: null, transfer_to_account_id: null };
  }
  async createTransaction(draft: TransactionDraft): Promise<Transaction> {
    const existing = this.state.transactions.find((t) => t.id === draft.id);
    if (existing) return existing; // idempotent
    const t0 = this.normalise(draft);
    this.validate(t0);
    const ts = nowIso();
    const t: Transaction = { ...t0, version: 1, created_at: ts, updated_at: ts };
    this.state.transactions.push(t);
    this.runAlerts([t.transaction_date]);
    this.commit();
    return t;
  }
  async updateTransaction(draft: TransactionDraft, expectedVersion: number): Promise<Transaction> {
    const i = this.state.transactions.findIndex((t) => t.id === draft.id);
    if (i < 0) throw new Error('Transaction not found');
    const cur = this.state.transactions[i];
    if (cur.version !== expectedVersion) throw new ConflictError();
    const t0 = this.normalise(draft);
    this.validate(t0);
    const next: Transaction = { ...cur, ...t0, version: cur.version + 1, updated_at: nowIso() };
    this.state.transactions[i] = next;
    this.runAlerts([cur.transaction_date, next.transaction_date]);
    this.commit();
    return next;
  }
  async deleteTransaction(id: UUID): Promise<void> {
    this.state.transactions = this.state.transactions.filter((t) => t.id !== id);
    for (const t of this.state.transactions) if (t.refund_of_id === id) t.refund_of_id = null;
    this.commit();
  }
  async bulkCreateTransactions(ts: TransactionDraft[]): Promise<number> {
    const ids = new Set(this.state.transactions.map((t) => t.id));
    const now = nowIso();
    const fresh = ts.filter((t) => !ids.has(t.id)).map((t) => this.normalise(t));
    fresh.forEach((t) => this.validate(t));
    this.state.transactions.push(...fresh.map((t) => ({ ...t, version: 1, created_at: now, updated_at: now })));
    this.runAlerts([...new Set(fresh.map((t) => t.transaction_date))]);
    this.commit();
    return fresh.length;
  }

  // Budgets ------------------------------------------------------------------
  async listBudgets(range?: DateRange): Promise<Budget[]> {
    await delay();
    return range ? this.state.budgets.filter((b) => b.period_start <= range.to && b.period_end >= range.from) : [...this.state.budgets];
  }
  async saveBudget(b: BudgetDraft): Promise<Budget> {
    const ts = nowIso();
    if (b.period_end < b.period_start) throw new Error('Period end must be after start.');
    const clash = this.state.budgets.find((x) => x.id !== b.id && x.category_id === b.category_id && x.period_start === b.period_start);
    if (clash) throw new Error('A budget for this category and period already exists.');
    let saved: Budget;
    if (b.id) {
      const i = this.state.budgets.findIndex((x) => x.id === b.id);
      if (i < 0) throw new Error('Budget not found');
      saved = this.state.budgets[i] = { ...this.state.budgets[i], ...b, id: b.id, updated_at: ts };
    } else {
      saved = { ...b, id: uuid(), created_at: ts, updated_at: ts };
      this.state.budgets.push(saved);
    }
    this.runAlerts([saved.period_start]);
    this.commit();
    return saved;
  }
  async saveBudgets(bs: BudgetDraft[]): Promise<number> {
    let n = 0;
    for (const b of bs) {
      const clash = this.state.budgets.find((x) => x.category_id === b.category_id && x.period_start === b.period_start);
      if (clash) continue;
      await this.saveBudget(b);
      n++;
    }
    return n;
  }
  async deleteBudget(id: UUID): Promise<void> {
    this.state.budgets = this.state.budgets.filter((b) => b.id !== id);
    this.state.alertEvents = this.state.alertEvents.filter((e) => e.budget_id !== id);
    this.commit();
  }

  // Recurring ----------------------------------------------------------------
  async listRecurring(): Promise<RecurringTransaction[]> {
    return [...this.state.recurring];
  }
  async saveRecurring(r: RecurringDraft): Promise<RecurringTransaction> {
    const ts = nowIso();
    if (r.id) {
      const i = this.state.recurring.findIndex((x) => x.id === r.id);
      if (i < 0) throw new Error('Schedule not found');
      this.state.recurring[i] = { ...this.state.recurring[i], ...r, id: r.id, updated_at: ts };
      this.commit();
      return this.state.recurring[i];
    }
    const rec: RecurringTransaction = { ...r, id: uuid(), created_at: ts, updated_at: ts };
    this.state.recurring.push(rec);
    this.commit();
    return rec;
  }
  async deleteRecurring(id: UUID): Promise<void> {
    this.state.recurring = this.state.recurring.filter((r) => r.id !== id);
    for (const t of this.state.transactions) if (t.recurring_id === id) {
      t.recurring_id = null;
      t.recurring_occurrence = null;
    }
    this.commit();
  }
  async postRecurring(id: UUID, due: ISODate, skip = false): Promise<UUID | null> {
    const r = this.state.recurring.find((x) => x.id === id);
    if (!r) throw new Error('Schedule not found');
    if (r.next_due_date !== due) return null;
    let txId: UUID | null = null;
    const already = this.state.transactions.find((t) => t.recurring_id === id && t.recurring_occurrence === due);
    if (!skip && !already) {
      const t = await this.createTransaction({
        id: uuid(), account_id: r.account_id, category_id: r.category_id, transaction_type: r.transaction_type, amount_paise: r.amount_paise,
        transaction_date: due, merchant: r.merchant, description: r.description, notes: null, payment_method: null, tags: [],
        transfer_from_account_id: null, transfer_to_account_id: null, transfer_group_id: null, recurring_id: id, recurring_occurrence: due, refund_of_id: null,
      });
      txId = t.id;
    }
    r.next_due_date = advanceDueDate(due, r.frequency, r.interval_count);
    if (r.end_date && r.next_due_date > r.end_date) r.is_active = false;
    r.updated_at = nowIso();
    this.commit();
    return txId;
  }

  // Notifications ------------------------------------------------------------
  async getNotificationPrefs(): Promise<NotificationPreferences> {
    return { ...this.state.prefs };
  }
  async updateNotificationPrefs(patch: Partial<NotificationPreferences>): Promise<NotificationPreferences> {
    this.state.prefs = { ...this.state.prefs, ...patch, updated_at: nowIso() };
    this.commit();
    return { ...this.state.prefs };
  }
  async listNotifications(limit = 100): Promise<AppNotification[]> {
    return [...this.state.notifications].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
  }
  async markNotificationsRead(ids: UUID[] | 'all'): Promise<void> {
    for (const n of this.state.notifications) if (ids === 'all' || ids.includes(n.id)) n.is_read = true;
    this.commit();
  }
  async deleteNotification(id: UUID): Promise<void> {
    this.state.notifications = this.state.notifications.filter((n) => n.id !== id);
    this.commit();
  }
  async listAlertEvents() {
    return [...this.state.alertEvents];
  }

  // Bulk ---------------------------------------------------------------------
  async exportAll(): Promise<ExportBundle> {
    const s = this.state;
    return { accounts: s.accounts, categories: s.categories, transactions: s.transactions, budgets: s.budgets, recurring: s.recurring };
  }
  async deleteAllData(): Promise<void> {
    const prefs = this.state.prefs;
    const profile = { ...this.state.profile, default_account_id: null };
    this.state = { ...generateDemoState(), accounts: [], categories: [], transactions: [], budgets: [], recurring: [], notifications: [], alertEvents: [], prefs, profile };
    this.commit();
  }
}
