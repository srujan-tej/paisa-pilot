/**
 * Data access contract. The UI talks only to this interface, so the same screens run
 * against the local demo store or Supabase. Business rules live in src/lib/finance.
 */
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
  TransactionType,
  UUID,
} from '@/types/domain';

export type Mode = 'demo' | 'cloud';

export interface BalanceRow {
  account_id: UUID;
  balance_paise: number;
  net_value_paise: number;
  is_liability: boolean;
}

export type SortKey = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';

export interface TransactionQuery {
  search?: string;
  from?: ISODate;
  to?: ISODate;
  categoryIds?: UUID[];
  accountId?: UUID;
  types?: TransactionType[];
  minPaise?: number;
  maxPaise?: number;
  sort?: SortKey;
  page: number; // 0-based
  pageSize: number;
}

export interface PagedTransactions {
  rows: Transaction[];
  total: number;
}

export type AccountDraft = Omit<Account, 'created_at' | 'updated_at' | 'id'> & { id?: UUID };
export type CategoryDraft = Omit<Category, 'created_at' | 'updated_at' | 'is_system' | 'id'> & { id?: UUID; is_system?: boolean };
export type BudgetDraft = Omit<Budget, 'created_at' | 'updated_at' | 'id'> & { id?: UUID };
export type RecurringDraft = Omit<RecurringTransaction, 'created_at' | 'updated_at' | 'id'> & { id?: UUID };

export interface ExportBundle {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurring: RecurringTransaction[];
}

export class ConflictError extends Error {
  constructor(message = 'This record was changed on another device. Reload to see the latest version before editing.') {
    super(message);
    this.name = 'ConflictError';
  }
}

export interface Repository {
  readonly mode: Mode;

  getProfile(): Promise<Profile>;
  updateProfile(patch: Partial<Omit<Profile, 'id' | 'created_at' | 'updated_at'>>): Promise<Profile>;

  listAccounts(): Promise<Account[]>;
  saveAccount(a: AccountDraft): Promise<Account>;
  deleteAccount(id: UUID): Promise<void>;
  getBalances(): Promise<BalanceRow[]>;

  listCategories(): Promise<Category[]>;
  saveCategory(c: CategoryDraft): Promise<Category>;
  deleteCategory(id: UUID): Promise<void>;
  reorderCategories(updates: { id: UUID; sort_order: number }[]): Promise<void>;
  seedStarterCategories(groups: string[] | null): Promise<number>;
  /** Number of transactions, budgets and subcategories referencing a category */
  categoryUsage(id: UUID): Promise<{ transactions: number; budgets: number; children: number }>;
  accountUsage(id: UUID): Promise<{ transactions: number }>;

  listTransactionsInRange(range: DateRange): Promise<Transaction[]>;
  queryTransactions(q: TransactionQuery): Promise<PagedTransactions>;
  getTransaction(id: UUID): Promise<Transaction | null>;
  createTransaction(t: TransactionDraft): Promise<Transaction>;
  updateTransaction(t: TransactionDraft, expectedVersion: number): Promise<Transaction>;
  deleteTransaction(id: UUID): Promise<void>;
  bulkCreateTransactions(ts: TransactionDraft[]): Promise<number>;

  listBudgets(range?: DateRange): Promise<Budget[]>;
  saveBudget(b: BudgetDraft): Promise<Budget>;
  saveBudgets(bs: BudgetDraft[]): Promise<number>;
  deleteBudget(id: UUID): Promise<void>;

  listRecurring(): Promise<RecurringTransaction[]>;
  saveRecurring(r: RecurringDraft): Promise<RecurringTransaction>;
  deleteRecurring(id: UUID): Promise<void>;
  /** Atomically create the occurrence (unless skip) and advance the schedule. Returns null if already handled. */
  postRecurring(id: UUID, due: ISODate, skip?: boolean): Promise<UUID | null>;

  getNotificationPrefs(): Promise<NotificationPreferences>;
  updateNotificationPrefs(patch: Partial<Omit<NotificationPreferences, 'id' | 'created_at' | 'updated_at'>>): Promise<NotificationPreferences>;
  listNotifications(limit?: number): Promise<AppNotification[]>;
  markNotificationsRead(ids: UUID[] | 'all'): Promise<void>;
  deleteNotification(id: UUID): Promise<void>;
  listAlertEvents(): Promise<BudgetAlertEvent[]>;

  exportAll(): Promise<ExportBundle>;
  deleteAllData(): Promise<void>;
}
