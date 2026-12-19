/**
 * Core domain types. All money is integer paise (₹1 = 100 paise).
 * Calendar dates are ISO strings `YYYY-MM-DD` in the user's timezone.
 */

export type UUID = string;
export type ISODate = string; // YYYY-MM-DD
export type ISODateTime = string;

export type AccountType = 'cash' | 'bank' | 'upi' | 'savings' | 'credit_card' | 'other';

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: 'Cash',
  bank: 'Bank Account',
  upi: 'UPI',
  savings: 'Savings Account',
  credit_card: 'Credit Card',
  other: 'Other',
};

/** Liability accounts: positive balance means money owed. */
export const LIABILITY_TYPES: AccountType[] = ['credit_card'];
export const isLiability = (t: AccountType) => LIABILITY_TYPES.includes(t);

export interface Account {
  id: UUID;
  name: string;
  account_type: AccountType;
  /** Natural sign: for assets the money held, for liabilities the amount owed. */
  opening_balance_paise: number;
  currency: string;
  description: string | null;
  include_in_net_worth: boolean;
  is_active: boolean;
  sort_order: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export type CategoryType = 'expense' | 'income';

export interface Category {
  id: UUID;
  name: string;
  parent_category_id: UUID | null;
  icon: string;
  color: string;
  category_type: CategoryType;
  is_system: boolean;
  is_archived: boolean;
  sort_order: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export type TransactionType = 'expense' | 'income' | 'transfer' | 'refund' | 'adjustment';

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  expense: 'Expense',
  income: 'Income',
  transfer: 'Transfer',
  refund: 'Refund',
  adjustment: 'Adjustment',
};

export type PaymentMethod = 'cash' | 'upi' | 'debit_card' | 'credit_card' | 'net_banking' | 'wallet' | 'other';
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  upi: 'UPI',
  debit_card: 'Debit card',
  credit_card: 'Credit card',
  net_banking: 'Net banking',
  wallet: 'Wallet',
  other: 'Other',
};

export interface Transaction {
  id: UUID;
  /** For transfers: the source account. */
  account_id: UUID;
  category_id: UUID | null;
  transaction_type: TransactionType;
  /**
   * Always > 0, except `adjustment`, where it is a signed change to the account's
   * net value (positive = more money / less owed).
   */
  amount_paise: number;
  transaction_date: ISODate;
  merchant: string | null;
  description: string | null;
  notes: string | null;
  payment_method: PaymentMethod | null;
  tags: string[];
  transfer_from_account_id: UUID | null;
  transfer_to_account_id: UUID | null;
  transfer_group_id: UUID | null;
  recurring_id: UUID | null;
  recurring_occurrence: ISODate | null;
  /** For refunds: the expense being reversed (optional). */
  refund_of_id: UUID | null;
  /** Optimistic-concurrency counter, incremented by the database on every update */
  version: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  /** Client-only: captured offline and waiting to sync */
  pending?: boolean;
}

/** What the forms submit. `id` is generated on the client so retries are idempotent. */
export type TransactionDraft = Omit<Transaction, 'created_at' | 'updated_at' | 'version' | 'pending'>;

export interface Budget {
  id: UUID;
  category_id: UUID;
  period_start: ISODate;
  period_end: ISODate;
  limit_paise: number;
  rollover_enabled: boolean;
  is_paused: boolean;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export type RecurringFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface RecurringTransaction {
  id: UUID;
  account_id: UUID;
  category_id: UUID | null;
  amount_paise: number;
  transaction_type: 'expense' | 'income';
  description: string;
  merchant: string | null;
  frequency: RecurringFrequency;
  interval_count: number;
  next_due_date: ISODate;
  end_date: ISODate | null;
  auto_create: boolean;
  remind: boolean;
  is_active: boolean;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface Profile {
  id: UUID;
  full_name: string | null;
  currency: string;
  timezone: string;
  date_format: 'dd MMM yyyy' | 'dd/MM/yyyy' | 'yyyy-MM-dd';
  default_account_id: UUID | null;
  onboarding_completed: boolean;
  monthly_report_reminder: boolean;
  allowance_category_ids: UUID[] | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface NotificationPreferences {
  id: UUID;
  in_app_enabled: boolean;
  browser_notifications_enabled: boolean;
  /** Ascending percentages. 100 = exhausted; overspending always fires above 100. */
  alert_thresholds: number[];
  recurring_reminders: boolean;
  monthly_report_reminder: boolean;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export type NotificationType =
  | 'budget_threshold'
  | 'budget_exceeded'
  | 'recurring_due'
  | 'monthly_report'
  | 'system';

export interface AppNotification {
  id: UUID;
  category_id: UUID | null;
  budget_id: UUID | null;
  notification_type: NotificationType;
  title: string;
  message: string;
  threshold_percentage: number | null;
  is_read: boolean;
  created_at: ISODateTime;
}

export interface BudgetAlertEvent {
  id: UUID;
  budget_id: UUID;
  threshold_percentage: number;
  triggered_at: ISODateTime;
}

export interface DateRange {
  from: ISODate; // inclusive
  to: ISODate; // inclusive
}
