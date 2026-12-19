/**
 * Illustrative sample data for demo mode. Clearly fictional; generated relative to
 * today so the demo always shows a "current" month. Never uploaded anywhere.
 */
import type {
  Account,
  AppNotification,
  Budget,
  BudgetAlertEvent,
  Category,
  ISODate,
  NotificationPreferences,
  Profile,
  RecurringTransaction,
  Transaction,
  TransactionType,
  UUID,
} from '@/types/domain';
import { STARTER_CATEGORIES } from '@/lib/finance/starterCategories';
import { addDays, addMonths, endOfMonth, isWeekend, monthRange, parseISODate, startOfMonth, todayInTz } from '@/lib/finance/dates';
import { DEFAULT_ALERT_THRESHOLDS } from '@/lib/finance/budgets';
import { evaluateAlerts } from './alertEngine';
import { nowIso, uuid } from './queryUtils';

export interface DemoState {
  version: 1;
  profile: Profile;
  prefs: NotificationPreferences;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurring: RecurringTransaction[];
  notifications: AppNotification[];
  alertEvents: BudgetAlertEvent[];
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildCategories(groups: string[] | null = null): Category[] {
  const ts = nowIso();
  const out: Category[] = [];
  STARTER_CATEGORIES.filter((g) => !groups || groups.includes(g.name)).forEach((g, gi) => {
    const pid = uuid();
    out.push({ id: pid, name: g.name, parent_category_id: null, icon: g.icon, color: g.color, category_type: g.type, is_system: true, is_archived: false, sort_order: gi, created_at: ts, updated_at: ts });
    g.children.forEach((c, ci) =>
      out.push({ id: uuid(), name: c, parent_category_id: pid, icon: g.icon, color: g.color, category_type: g.type, is_system: true, is_archived: false, sort_order: ci, created_at: ts, updated_at: ts }),
    );
  });
  return out;
}

export function emptyDemoState(): DemoState {
  const ts = nowIso();
  return {
    version: 1,
    profile: {
      id: 'demo-user', full_name: 'Demo User', currency: 'INR', timezone: 'Asia/Kolkata', date_format: 'dd MMM yyyy',
      default_account_id: null, onboarding_completed: true, monthly_report_reminder: true, allowance_category_ids: null,
      created_at: ts, updated_at: ts,
    },
    prefs: {
      id: 'demo-prefs', in_app_enabled: true, browser_notifications_enabled: false, alert_thresholds: [...DEFAULT_ALERT_THRESHOLDS],
      recurring_reminders: true, monthly_report_reminder: true, created_at: ts, updated_at: ts,
    },
    accounts: [], categories: [], transactions: [], budgets: [], recurring: [], notifications: [], alertEvents: [],
  };
}

export function generateDemoState(today: ISODate = todayInTz()): DemoState {
  const r = rng(20261219);
  const between = (a: number, b: number) => Math.round((a + r() * (b - a)) / 10) * 10 * 100; // whole ₹10s, in paise
  const chance = (p: number) => r() < p;
  const state = emptyDemoState();
  const ts = nowIso();

  const acc = (name: string, account_type: Account['account_type'], opening: number, sort: number, description: string | null = null): Account => ({
    id: uuid(), name, account_type, opening_balance_paise: opening * 100, currency: 'INR', description, include_in_net_worth: true,
    is_active: true, sort_order: sort, created_at: ts, updated_at: ts,
  });
  const bank = acc('HDFC Bank', 'bank', 85000, 0, 'Salary account');
  const cash = acc('Cash', 'cash', 2500, 1);
  const upi = acc('UPI Wallet', 'upi', 1500, 2);
  const savings = acc('Savings', 'savings', 200000, 3, 'Emergency fund');
  const card = acc('HDFC Credit Card', 'credit_card', 0, 4);
  state.accounts = [bank, cash, upi, savings, card];
  state.profile.default_account_id = upi.id;

  state.categories = buildCategories();
  const cat = (name: string): UUID => state.categories.find((c) => c.name === name)!.id;

  const txs: Transaction[] = [];
  const add = (
    date: ISODate,
    type: TransactionType,
    rupeesPaise: number,
    account: Account,
    category: string | null,
    description: string,
    extra: Partial<Transaction> = {},
  ) => {
    if (date > today) return;
    txs.push({
      id: uuid(), account_id: account.id, category_id: category ? cat(category) : null, transaction_type: type, amount_paise: rupeesPaise,
      transaction_date: date, merchant: extra.merchant ?? null, description, notes: null, payment_method: extra.payment_method ?? null, tags: extra.tags ?? [],
      transfer_from_account_id: type === 'transfer' ? account.id : null, transfer_to_account_id: extra.transfer_to_account_id ?? null,
      transfer_group_id: null, recurring_id: null, recurring_occurrence: null, refund_of_id: null, version: 1,
      created_at: `${date}T10:00:00.000Z`, updated_at: `${date}T10:00:00.000Z`,
    });
  };

  const currentStart = startOfMonth(today);
  for (let m = 6; m >= 0; m--) {
    const start = addMonths(currentStart, -m);
    const range = monthRange(start);
    const { y, m: mm } = parseISODate(start);
    const d = (day: number) => `${y}-${String(mm).padStart(2, '0')}-${String(Math.min(day, parseISODate(range.to).day)).padStart(2, '0')}`;
    const isCurrent = m === 0;
    const drift = 1 + (6 - m) * 0.03; // spending creeps up a little over time

    add(d(1), 'income', 6500000, bank, 'Salary', 'Salary', { merchant: 'Acme Technologies', payment_method: 'net_banking' });
    if (chance(0.5)) add(d(18), 'income', between(4000, 12000), bank, 'Freelance', 'Freelance project', { payment_method: 'upi' });
    add(d(3), 'expense', 1500000, bank, 'Rent', 'Monthly rent', { merchant: 'Landlord', payment_method: 'net_banking' });
    add(d(6), 'expense', between(1100, 1900), bank, 'Electricity', 'Electricity bill', { merchant: 'TSSPDCL', payment_method: 'upi' });
    add(d(8), 'expense', 79900, bank, 'Internet', 'Broadband', { merchant: 'ACT Fibernet', payment_method: 'upi' });
    add(d(5), 'expense', 150000, upi, 'Gym Membership', 'Gym', { merchant: 'Cult Fitness', payment_method: 'upi' });
    add(d(12), 'expense', 64900, card, 'Subscriptions', 'Netflix', { merchant: 'Netflix', payment_method: 'credit_card' });
    add(d(12), 'expense', 11900, card, 'Subscriptions', 'Spotify', { merchant: 'Spotify', payment_method: 'credit_card' });
    add(d(2), 'transfer', 200000, bank, null, 'ATM withdrawal', { transfer_to_account_id: cash.id });
    add(d(16), 'transfer', 200000, bank, null, 'ATM withdrawal', { transfer_to_account_id: cash.id });
    add(d(1), 'transfer', 700000, bank, null, 'Top up UPI wallet', { transfer_to_account_id: upi.id });
    add(d(15), 'transfer', 700000, bank, null, 'Top up UPI wallet', { transfer_to_account_id: upi.id });
    add(d(10), 'transfer', 1000000, bank, null, 'Monthly savings', { transfer_to_account_id: savings.id });
    add(d(20), 'expense', 500000, bank, 'Investments', 'SIP — Index fund', { merchant: 'Zerodha Coin', payment_method: 'net_banking' });

    for (let day = range.from; day <= range.to; day = addDays(day, 1)) {
      const weekend = isWeekend(day);
      if (chance(weekend ? 0.55 : 0.4)) add(day, 'expense', Math.round(between(80, 160) * drift / 1000) * 1000 || 8000, upi, 'Coffee', 'Coffee', { merchant: chance(0.5) ? 'Third Wave Coffee' : 'Starbucks', payment_method: 'upi' });
      if (chance(0.3)) add(day, 'expense', between(20, 40), cash, 'Tea', 'Chai', { merchant: 'Tea stall', payment_method: 'cash' });
      if (chance(weekend ? 0.35 : 0.12)) add(day, 'expense', Math.round(between(220, 520) * drift), upi, 'Eating Out', 'Lunch out', { merchant: chance(0.5) ? 'Paradise Biryani' : 'Chutneys', payment_method: 'upi' });
      if (chance(0.08)) add(day, 'expense', between(250, 600), card, 'Online Food Orders', 'Swiggy order', { merchant: 'Swiggy', payment_method: 'credit_card' });
      if (chance(0.06)) add(day, 'expense', between(80, 300), upi, 'Cab / Auto', 'Auto', { merchant: 'Rapido', payment_method: 'upi' });
      if (chance(0.15)) add(day, 'expense', between(30, 120), cash, 'Snacks', 'Snacks', { payment_method: 'cash' });
    }
    for (let w = 0; w < 5; w++) {
      const day = addDays(range.from, w * 7 + 1);
      if (day > range.to) break;
      add(day, 'expense', between(300, 450), cash, 'Chicken', 'Chicken', { merchant: 'Licious', payment_method: 'cash' });
      add(addDays(day, 2), 'expense', between(90, 130), cash, 'Eggs', 'Eggs (tray)', { payment_method: 'cash' });
      add(addDays(day, 1), 'expense', between(550, 1000), upi, 'Groceries', 'Weekly groceries', { merchant: chance(0.5) ? 'DMart' : 'Ratnadeep', payment_method: 'upi' });
      if (chance(0.6)) add(addDays(day, 3), 'expense', between(120, 250), upi, 'Vegetables', 'Vegetables', { payment_method: 'upi' });
      if (chance(0.4)) add(addDays(day, 4), 'expense', between(100, 220), upi, 'Fruits', 'Fruits', { payment_method: 'upi' });
      add(addDays(day, 4), 'expense', Math.round(between(500, 750) * drift), card, 'Fuel', 'Petrol', { merchant: 'Indian Oil', payment_method: 'credit_card' });
    }
    if (chance(0.7)) add(d(14), 'expense', between(700, 1800), card, 'Clothes', 'Clothes', { merchant: 'Myntra', payment_method: 'credit_card' });
    if (chance(0.6)) add(d(21), 'expense', between(350, 700), upi, 'Movies', 'Movie night', { merchant: 'PVR', payment_method: 'upi' });
    if (chance(0.5)) add(d(9), 'expense', between(200, 450), cash, 'Haircut', 'Haircut', { payment_method: 'cash' });
    if (chance(0.5)) add(d(24), 'expense', between(250, 600), upi, 'Skincare', 'Skincare', { merchant: 'Nykaa', payment_method: 'upi' });
    if (chance(0.4)) add(d(11), 'expense', between(300, 900), upi, 'Supplements', 'Whey protein', { merchant: 'MuscleBlaze', payment_method: 'upi' });
    if (chance(0.3)) add(d(26), 'expense', between(500, 1500), card, 'Electronics', 'Accessories', { merchant: 'Amazon', payment_method: 'credit_card' });

    // Pay last month's card bill in full on the 15th (a transfer, not an expense)
    if (m < 6) {
      const prev = monthRange(addMonths(start, -1));
      const cardSpend = txs
        .filter((t) => t.account_id === card.id && t.transaction_date >= prev.from && t.transaction_date <= prev.to)
        .reduce((a, t) => a + (t.transaction_type === 'expense' ? t.amount_paise : t.transaction_type === 'refund' ? -t.amount_paise : 0), 0);
      if (cardSpend > 0) add(d(15), 'transfer', cardSpend, bank, null, 'Credit card bill payment', { transfer_to_account_id: card.id });
    }

    if (isCurrent) {
      // One unusually large restaurant bill and one refund, to illustrate detection and refunds
      const big = addDays(today, -2) >= range.from ? addDays(today, -2) : today;
      add(big, 'expense', 280000, card, 'Restaurants', 'Anniversary dinner', { merchant: 'Olive Bistro', payment_method: 'credit_card', tags: ['celebration'] });
      add(d(Math.max(1, parseISODate(today).day - 1)), 'refund', 60000, card, 'Clothes', 'Myntra return', { merchant: 'Myntra', payment_method: 'credit_card' });
    }
    if (m >= 3) add(d(15), 'expense', between(180, 280), upi, 'Restaurants', 'Dinner', { merchant: 'Chutneys', payment_method: 'upi' });
    if (m < 6 && m > 0) for (const day of [5, 19]) add(d(day), 'expense', between(200, 300), upi, 'Restaurants', 'Dinner', { merchant: 'Chutneys', payment_method: 'upi' });
  }
  state.transactions = txs;

  // Budgets for the last 3 months including the current one (spec sample values)
  const limits: [string, number][] = [
    ['Eating Out', 2000], ['Chicken', 1500], ['Eggs', 600], ['Coffee', 2000], ['Tea', 300], ['Fuel', 2500],
    ['Groceries', 3500], ['Clothes', 1500], ['Entertainment', 1500], ['Personal', 900], ['Online Food Orders', 800],
  ];
  for (let m = 2; m >= 0; m--) {
    const range = monthRange(addMonths(currentStart, -m));
    for (const [name, rupees] of limits) {
      state.budgets.push({
        id: uuid(), category_id: cat(name), period_start: range.from, period_end: range.to, limit_paise: rupees * 100,
        rollover_enabled: false, is_paused: false, created_at: ts, updated_at: ts,
      });
    }
  }

  const rec = (description: string, category: string, amount: number, account: Account, day: number, type: 'expense' | 'income' = 'expense', auto = false): RecurringTransaction => {
    let due = `${currentStart.slice(0, 8)}${String(Math.min(day, parseISODate(endOfMonth(today)).day)).padStart(2, '0')}`;
    if (due <= today) due = addMonths(due, 1);
    return {
      id: uuid(), account_id: account.id, category_id: cat(category), amount_paise: amount, transaction_type: type, description, merchant: null,
      frequency: 'monthly', interval_count: 1, next_due_date: due, end_date: null, auto_create: auto, remind: true, is_active: true, created_at: ts, updated_at: ts,
    };
  };
  state.recurring = [
    rec('Monthly rent', 'Rent', 1500000, bank, 3),
    rec('Salary', 'Salary', 6500000, bank, 1, 'income'),
    rec('Netflix', 'Subscriptions', 64900, card, 12),
    rec('Gym', 'Gym Membership', 150000, upi, 5),
    { ...rec('Mobile recharge', 'Internet', 29900, upi, 28), next_due_date: addDays(today, -1) }, // overdue example
  ];

  // Seed alert history for the current month's budgets
  const { events, notifications } = evaluateAlerts(
    { budgets: state.budgets, transactions: state.transactions, categories: state.categories, alertEvents: [], notifications: [], prefs: state.prefs },
    [today],
  );
  state.alertEvents = events;
  state.notifications = notifications;
  return state;
}
