import { describe, expect, it } from 'vitest';
import { account, budget, category, tx } from './testUtils';
import { formatPaise, groupIndian, parseRupeesToPaise, percentChange } from './money';
import {
  addMonths,
  daysInMonth,
  daysRemainingInMonth,
  isValidISODate,
  monthRange,
  parseFlexibleDate,
  samePeriodPreviousMonth,
  toLocalDate,
} from './dates';
import {
  buildCategoryIndex,
  computeAccountBalances,
  computeNetWorth,
  computePeriodTotals,
  spendingByCategory,
  spendingByRootCategory,
  spendingForCategoryTree,
} from './ledger';
import {
  calcBudgetNumbers,
  computeBudgetStatuses,
  computeDailyAllowance,
  evaluateThresholdCrossings,
  OVERSPEND_THRESHOLD,
} from './budgets';
import { categoryChanges, detectUnusualTransactions, monthComparisons, forecastMonth, detectRecurring } from './analytics';
import { advanceDueDate, dueOccurrences } from './recurring';
import { guessMapping, parseCsv, summariseImport, validateImport } from './csv';

const R = (r: number) => r * 100; // rupees -> paise

describe('money', () => {
  it('parses rupee strings into integer paise', () => {
    expect(parseRupeesToPaise('150')).toBe(15000);
    expect(parseRupeesToPaise('₹1,25,000.50')).toBe(12500050);
    expect(parseRupeesToPaise('80.5')).toBe(8050);
    expect(parseRupeesToPaise('-200')).toBe(-20000);
    expect(parseRupeesToPaise('(1,200.00)')).toBe(-120000);
    expect(parseRupeesToPaise('0.1')).toBe(10);
    expect(parseRupeesToPaise('12.345')).toBeNull();
    expect(parseRupeesToPaise('abc')).toBeNull();
    expect(parseRupeesToPaise('')).toBeNull();
  });
  it('avoids float drift: 0.1 + 0.2 in paise', () => {
    const total = [parseRupeesToPaise('0.1')!, parseRupeesToPaise('0.2')!].reduce((a, b) => a + b, 0);
    expect(total).toBe(30);
  });
  it('formats in Indian numbering', () => {
    expect(formatPaise(R(1500))).toBe('₹1,500');
    expect(formatPaise(R(25000))).toBe('₹25,000');
    expect(formatPaise(R(125000))).toBe('₹1,25,000');
    expect(formatPaise(R(1000000))).toBe('₹10,00,000');
    expect(formatPaise(-R(250))).toBe('-₹250');
    expect(formatPaise(15050)).toBe('₹150.50');
    expect(groupIndian(123456789)).toBe('12,34,56,789');
  });
  it('handles percentage change with zero base', () => {
    expect(percentChange(R(2400), R(1800))).toBe(33.3);
    expect(percentChange(100, 0)).toBeNull();
  });
});

describe('budget calculation', () => {
  it('₹2,000 budget, ₹1,570 spent → ₹430 remaining, 78.5%', () => {
    const n = calcBudgetNumbers(R(2000), R(1570));
    expect(n.remaining_paise).toBe(R(430));
    expect(n.utilisation).toBe(78.5);
    expect(n.overspent_paise).toBe(0);
  });
  it('overspending: ₹2,000 budget, ₹2,250 spent → -₹250, ₹250 over, 112.5% (not capped)', () => {
    const n = calcBudgetNumbers(R(2000), R(2250));
    expect(n.remaining_paise).toBe(-R(250));
    expect(n.overspent_paise).toBe(R(250));
    expect(n.utilisation).toBe(112.5);
    expect(n.bar_percent).toBe(100);
  });
  it('budget on a parent includes subcategories; refunds reduce spending', () => {
    const food = category({ name: 'Food' });
    const coffee = category({ name: 'Coffee', parent_category_id: food.id });
    const acc = account();
    const b = budget({ category_id: food.id, limit_paise: R(1000) });
    const txs = [
      tx({ transaction_type: 'expense', amount_paise: R(300), account_id: acc.id, category_id: food.id }),
      tx({ transaction_type: 'expense', amount_paise: R(500), account_id: acc.id, category_id: coffee.id }),
      tx({ transaction_type: 'refund', amount_paise: R(100), account_id: acc.id, category_id: coffee.id }),
      tx({ transaction_type: 'expense', amount_paise: R(999), account_id: acc.id, category_id: coffee.id, transaction_date: '2026-04-01' }),
    ];
    const [s] = computeBudgetStatuses([b], [b], txs, [food, coffee]);
    expect(s.spent_paise).toBe(R(700));
    expect(s.remaining_paise).toBe(R(300));
    expect(s.state).toBe('approaching'); // 70% used
  });
  it('rollover carries only unused funds into a contiguous next month', () => {
    const c = category();
    const acc = account();
    const mar = budget({ category_id: c.id, limit_paise: R(1000), rollover_enabled: true });
    const apr = budget({ category_id: c.id, limit_paise: R(1000), rollover_enabled: true, period_start: '2026-04-01', period_end: '2026-04-30' });
    const txs = [tx({ transaction_type: 'expense', amount_paise: R(600), account_id: acc.id, category_id: c.id })];
    const [, a] = computeBudgetStatuses([mar, apr], [mar, apr], txs, [c]);
    expect(a.rollover_paise).toBe(R(400));
    expect(a.effective_limit_paise).toBe(R(1400));
  });
  it('no rollover by default', () => {
    const c = category();
    const mar = budget({ category_id: c.id, limit_paise: R(1000) });
    const apr = budget({ category_id: c.id, limit_paise: R(1000), period_start: '2026-04-01', period_end: '2026-04-30' });
    const [, a] = computeBudgetStatuses([mar, apr], [mar, apr], [], [c]);
    expect(a.rollover_paise).toBe(0);
  });
});

describe('daily allowance', () => {
  it('₹4,000 remaining with 10 days left → ₹400/day', () => {
    const c1 = category();
    const c2 = category();
    const b1 = budget({ category_id: c1.id, limit_paise: R(3000), period_start: '2026-04-01', period_end: '2026-04-30' });
    const b2 = budget({ category_id: c2.id, limit_paise: R(1000), period_start: '2026-04-01', period_end: '2026-04-30' });
    const statuses = computeBudgetStatuses([b1, b2], [b1, b2], [], [c1, c2]);
    const a = computeDailyAllowance(statuses, '2026-04-21');
    expect(a.days_remaining).toBe(10);
    expect(a.daily_paise).toBe(R(400));
  });
  it('an exceeded budget contributes zero, never negative', () => {
    const c1 = category();
    const c2 = category();
    const acc = account();
    const b1 = budget({ category_id: c1.id, limit_paise: R(1000) });
    const b2 = budget({ category_id: c2.id, limit_paise: R(500) });
    const txs = [tx({ transaction_type: 'expense', amount_paise: R(2000), account_id: acc.id, category_id: c1.id })];
    const statuses = computeBudgetStatuses([b1, b2], [b1, b2], txs, [c1, c2]);
    const a = computeDailyAllowance(statuses, '2026-03-27');
    expect(a.remaining_paise).toBe(R(500));
    expect(a.days_remaining).toBe(5);
    expect(a.daily_paise).toBe(R(100));
    expect(a.exceeded_count).toBe(1);
    const onlyExceeded = computeDailyAllowance([statuses[0]], '2026-03-27');
    expect(onlyExceeded.daily_paise).toBe(0);
  });
});

describe('income and savings', () => {
  it('income ₹30,000, expenses ₹18,000 → savings ₹12,000 at 40%', () => {
    const acc = account();
    const t = computePeriodTotals([
      tx({ transaction_type: 'income', amount_paise: R(30000), account_id: acc.id }),
      tx({ transaction_type: 'expense', amount_paise: R(18000), account_id: acc.id }),
    ]);
    expect(t.net_savings_paise).toBe(R(12000));
    expect(t.savings_rate).toBe(40);
  });
  it('zero income yields null savings rate instead of dividing by zero', () => {
    const acc = account();
    const t = computePeriodTotals([tx({ transaction_type: 'expense', amount_paise: R(100), account_id: acc.id })]);
    expect(t.savings_rate).toBeNull();
    expect(t.net_savings_paise).toBe(-R(100));
  });
  it('refunds reduce expenses', () => {
    const acc = account();
    const t = computePeriodTotals([
      tx({ transaction_type: 'expense', amount_paise: R(1000), account_id: acc.id }),
      tx({ transaction_type: 'refund', amount_paise: R(250), account_id: acc.id }),
    ]);
    expect(t.expenses_paise).toBe(R(750));
    expect(t.refunds_paise).toBe(R(250));
  });
});

describe('transfers', () => {
  it('₹5,000 bank → cash moves money without touching income/expenses', () => {
    const bank = account({ name: 'Bank', opening_balance_paise: R(20000) });
    const cash = account({ name: 'Cash', account_type: 'cash', opening_balance_paise: R(1000) });
    const t = tx({ transaction_type: 'transfer', amount_paise: R(5000), account_id: bank.id, transfer_from_account_id: bank.id, transfer_to_account_id: cash.id });
    const bal = computeAccountBalances([bank, cash], [t]);
    expect(bal.get(bank.id)!.balance_paise).toBe(R(15000));
    expect(bal.get(cash.id)!.balance_paise).toBe(R(6000));
    const totals = computePeriodTotals([t]);
    expect(totals.income_paise).toBe(0);
    expect(totals.expenses_paise).toBe(0);
    expect(computeNetWorth([bank, cash], bal).net_worth_paise).toBe(R(21000));
  });
});

describe('credit cards', () => {
  it('purchase raises liability; payment from bank lowers it without a second expense', () => {
    const bank = account({ opening_balance_paise: R(10000) });
    const card = account({ name: 'Card', account_type: 'credit_card', opening_balance_paise: 0 });
    const purchase = tx({ transaction_type: 'expense', amount_paise: R(1000), account_id: card.id });
    let bal = computeAccountBalances([bank, card], [purchase]);
    expect(bal.get(card.id)!.balance_paise).toBe(R(1000)); // owed
    expect(bal.get(card.id)!.is_liability).toBe(true);
    expect(computePeriodTotals([purchase]).income_paise).toBe(0);
    expect(computeNetWorth([bank, card], bal).net_worth_paise).toBe(R(9000));

    const payment = tx({ transaction_type: 'transfer', amount_paise: R(1000), account_id: bank.id, transfer_from_account_id: bank.id, transfer_to_account_id: card.id });
    bal = computeAccountBalances([bank, card], [purchase, payment]);
    expect(bal.get(bank.id)!.balance_paise).toBe(R(9000));
    expect(bal.get(card.id)!.balance_paise).toBe(0);
    const totals = computePeriodTotals([purchase, payment]);
    expect(totals.expenses_paise).toBe(R(1000)); // counted once
    expect(computeNetWorth([bank, card], bal).net_worth_paise).toBe(R(9000));
  });
  it('opening card balance is treated as amount owed', () => {
    const card = account({ account_type: 'credit_card', opening_balance_paise: R(5000) });
    const bal = computeAccountBalances([card], []);
    expect(bal.get(card.id)!.net_value_paise).toBe(-R(5000));
    expect(computeNetWorth([card], bal).liabilities_paise).toBe(R(5000));
  });
  it('refund to a credit card reduces the amount owed', () => {
    const card = account({ account_type: 'credit_card' });
    const bal = computeAccountBalances([card], [
      tx({ transaction_type: 'expense', amount_paise: R(1000), account_id: card.id }),
      tx({ transaction_type: 'refund', amount_paise: R(400), account_id: card.id }),
    ]);
    expect(bal.get(card.id)!.balance_paise).toBe(R(600));
  });
  it('adjustments change balance but not income/expense', () => {
    const cash = account({ account_type: 'cash', opening_balance_paise: R(500) });
    const adj = tx({ transaction_type: 'adjustment', amount_paise: -R(120), account_id: cash.id });
    expect(computeAccountBalances([cash], [adj]).get(cash.id)!.balance_paise).toBe(R(380));
    const t = computePeriodTotals([adj]);
    expect(t.expenses_paise).toBe(0);
    expect(t.income_paise).toBe(0);
  });
});

describe('dates', () => {
  it('month boundaries and lengths', () => {
    expect(monthRange('2026-03-15')).toEqual({ from: '2026-03-01', to: '2026-03-31' });
    expect(monthRange('2026-04-30')).toEqual({ from: '2026-04-01', to: '2026-04-30' });
    expect(daysInMonth(2026, 2)).toBe(28);
  });
  it('leap-year February', () => {
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2100, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(monthRange('2028-02-10').to).toBe('2028-02-29');
    expect(isValidISODate('2028-02-29')).toBe(true);
    expect(isValidISODate('2027-02-29')).toBe(false);
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
  });
  it('first and last day of month are included in totals', () => {
    const acc = account();
    const r = monthRange('2026-03-01');
    const t = computePeriodTotals(
      [
        tx({ transaction_type: 'expense', amount_paise: 100, account_id: acc.id, transaction_date: '2026-03-01' }),
        tx({ transaction_type: 'expense', amount_paise: 200, account_id: acc.id, transaction_date: '2026-03-31' }),
        tx({ transaction_type: 'expense', amount_paise: 400, account_id: acc.id, transaction_date: '2026-02-28' }),
        tx({ transaction_type: 'expense', amount_paise: 800, account_id: acc.id, transaction_date: '2026-04-01' }),
      ],
      r,
    );
    expect(t.expenses_paise).toBe(300);
  });
  it('transactions near midnight in Asia/Kolkata land on the IST calendar day', () => {
    // 18:29:59Z = 23:59:59 IST on 31 Jan; 18:30:00Z = 00:00 IST on 1 Feb
    expect(toLocalDate('2026-01-31T18:29:59Z', 'Asia/Kolkata')).toBe('2026-01-31');
    expect(toLocalDate('2026-01-31T18:30:00Z', 'Asia/Kolkata')).toBe('2026-02-01');
    // Same instant is still 31 Jan in UTC
    expect(toLocalDate('2026-01-31T18:30:00Z', 'UTC')).toBe('2026-01-31');
    // Leap day boundary
    expect(toLocalDate('2028-02-29T18:45:00Z', 'Asia/Kolkata')).toBe('2028-03-01');
    expect(parseFlexibleDate('2026-03-31T23:30:00+05:30', 'Asia/Kolkata')).toBe('2026-03-31');
    expect(parseFlexibleDate('2026-03-31T18:31:00Z', 'Asia/Kolkata')).toBe('2026-04-01');
  });
  it('days remaining includes today', () => {
    expect(daysRemainingInMonth('2026-04-21')).toBe(10);
    expect(daysRemainingInMonth('2026-04-30')).toBe(1);
    expect(daysRemainingInMonth('2026-05-01', '2026-04-01')).toBe(0);
    expect(daysRemainingInMonth('2028-02-01')).toBe(29);
  });
  it('same point last month clamps to shorter months', () => {
    expect(samePeriodPreviousMonth({ from: '2026-03-01', to: '2026-03-31' })).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(samePeriodPreviousMonth({ from: '2026-12-01', to: '2026-12-19' })).toEqual({ from: '2026-11-01', to: '2026-11-19' });
  });
  it('parses common Indian date formats', () => {
    expect(parseFlexibleDate('19/12/2026')).toBe('2026-12-19');
    expect(parseFlexibleDate('19-12-26')).toBe('2026-12-19');
    expect(parseFlexibleDate('19 Dec 2026')).toBe('2026-12-19');
    expect(parseFlexibleDate('05-Jan-26')).toBe('2026-01-05');
    expect(parseFlexibleDate('31/02/2026')).toBeNull();
    expect(parseFlexibleDate('12/19/2026', 'Asia/Kolkata', 'MDY')).toBe('2026-12-19');
  });
});

describe('category aggregation', () => {
  it('parent totals equal sum of children, no double counting', () => {
    const food = category({ name: 'Food' });
    const coffee = category({ name: 'Coffee', parent_category_id: food.id });
    const tea = category({ name: 'Tea', parent_category_id: food.id });
    const fuel = category({ name: 'Fuel' });
    const acc = account();
    const txs = [
      tx({ transaction_type: 'expense', amount_paise: R(80), account_id: acc.id, category_id: coffee.id }),
      tx({ transaction_type: 'expense', amount_paise: R(30), account_id: acc.id, category_id: tea.id }),
      tx({ transaction_type: 'expense', amount_paise: R(150), account_id: acc.id, category_id: food.id }),
      tx({ transaction_type: 'expense', amount_paise: R(200), account_id: acc.id, category_id: fuel.id }),
      tx({ transaction_type: 'transfer', amount_paise: R(9999), account_id: acc.id, transfer_to_account_id: 'x' }),
    ];
    const index = buildCategoryIndex([food, coffee, tea, fuel]);
    const roots = spendingByRootCategory(txs, index);
    expect(roots.get(food.id)).toBe(R(260));
    expect(roots.get(fuel.id)).toBe(R(200));
    const leafTotal = [...spendingByCategory(txs).values()].reduce((a, b) => a + b, 0);
    const rootTotal = [...roots.values()].reduce((a, b) => a + b, 0);
    expect(leafTotal).toBe(rootTotal);
    expect(rootTotal).toBe(computePeriodTotals(txs).expenses_paise);
    expect(spendingForCategoryTree(txs, index, coffee.id)).toBe(R(80));
  });
  it('archived categories keep their historical totals', () => {
    const old = category({ name: 'Old', is_archived: true });
    const acc = account();
    const index = buildCategoryIndex([old]);
    expect(spendingByRootCategory([tx({ transaction_type: 'expense', amount_paise: 500, account_id: acc.id, category_id: old.id })], index).get(old.id)).toBe(500);
  });
});

describe('budget threshold crossings', () => {
  const T = [50, 70, 85, 100];
  it('fires each threshold once, as it is crossed', () => {
    const fired: number[] = [];
    const step = (spent: number) => {
      const d = evaluateThresholdCrossings(T, fired, spent, R(2000));
      fired.push(...d.record);
      return d.notify;
    };
    expect(step(R(900))).toBeNull(); // 45%
    expect(step(R(1000))).toBe(50);
    expect(step(R(1100))).toBeNull(); // still 55%, no repeat
    expect(step(R(1400))).toBe(70);
    expect(step(R(1700))).toBe(85);
    expect(step(R(2000))).toBe(100);
    expect(step(R(2250))).toBe(OVERSPEND_THRESHOLD);
    expect(step(R(2500))).toBeNull();
  });
  it('a single big expense records all crossed thresholds but notifies once', () => {
    const d = evaluateThresholdCrossings(T, [], R(1800), R(2000));
    expect(d.record).toEqual([50, 70, 85]);
    expect(d.notify).toBe(85);
  });
  it('new period (no fired events) starts fresh', () => {
    expect(evaluateThresholdCrossings(T, [], R(1500), R(2000)).notify).toBe(70);
  });
  it('custom thresholds', () => {
    expect(evaluateThresholdCrossings([60, 90], [], R(1250), R(2000)).notify).toBe(60);
  });
});

describe('monthly comparisons', () => {
  const acc = account();
  const c = category({ name: 'Eating Out' });
  const txs = [
    tx({ transaction_type: 'expense', amount_paise: R(1800), account_id: acc.id, category_id: c.id, transaction_date: '2026-02-10' }),
    tx({ transaction_type: 'expense', amount_paise: R(2400), account_id: acc.id, category_id: c.id, transaction_date: '2026-03-10' }),
    tx({ transaction_type: 'expense', amount_paise: R(500), account_id: acc.id, category_id: c.id, transaction_date: '2026-02-25' }),
  ];
  it('this month vs last month (full) and vs same elapsed days', () => {
    const cmp = monthComparisons(txs, '2026-03-01', '2026-03-15');
    expect(cmp.vsLastMonth.previous_paise).toBe(R(2300));
    expect(cmp.vsSamePointLastMonth.previous_paise).toBe(R(1800));
    expect(cmp.vsSamePointLastMonth.change_paise).toBe(R(600));
    expect(cmp.vsSamePointLastMonth.change_percent).toBe(33.3);
    expect(cmp.vs3MonthAvg).toBeNull(); // only 1 month of history
  });
  it('category changes', () => {
    const ch = categoryChanges(txs, [c], { from: '2026-03-01', to: '2026-03-31' }, { from: '2026-02-01', to: '2026-02-28' });
    expect(ch[0].change_paise).toBe(R(100));
  });
});

describe('unusual transactions', () => {
  it('flags a ₹1,200 restaurant bill against a ₹250 average and explains why', () => {
    const acc = account();
    const c = category({ name: 'Restaurants' });
    const hist = [240, 260, 250, 230, 270, 250].map((r, i) =>
      tx({ transaction_type: 'expense', amount_paise: R(r), account_id: acc.id, category_id: c.id, transaction_date: `2026-0${(i % 3) + 1}-1${i}` }),
    );
    const big = tx({ transaction_type: 'expense', amount_paise: R(1200), account_id: acc.id, category_id: c.id, transaction_date: '2026-03-28' });
    const flags = detectUnusualTransactions([...hist, big], { from: '2026-03-01', to: '2026-03-31' }, [c]);
    expect(flags).toHaveLength(1);
    expect(flags[0].transaction.id).toBe(big.id);
    expect(flags[0].reason).toContain('₹250');
    expect(flags[0].reason).toContain('₹1,200');
  });
  it('needs enough history before flagging anything', () => {
    const acc = account();
    const c = category();
    const flags = detectUnusualTransactions(
      [tx({ transaction_type: 'expense', amount_paise: R(100), account_id: acc.id, category_id: c.id }), tx({ transaction_type: 'expense', amount_paise: R(5000), account_id: acc.id, category_id: c.id })],
      { from: '2026-03-01', to: '2026-03-31' },
      [c],
    );
    expect(flags).toHaveLength(0);
  });
});

describe('recurring', () => {
  it('advances monthly dates with clamping and leap years', () => {
    expect(advanceDueDate('2028-01-31', 'monthly')).toBe('2028-02-29');
    expect(advanceDueDate('2028-02-29', 'yearly')).toBe('2029-02-28');
    expect(advanceDueDate('2026-12-28', 'weekly')).toBe('2027-01-04');
  });
  it('lists due occurrences without duplicates', () => {
    const due = dueOccurrences({ next_due_date: '2026-01-05', frequency: 'monthly', interval_count: 1, end_date: null, is_active: true }, '2026-03-10');
    expect(due).toEqual(['2026-01-05', '2026-02-05', '2026-03-05']);
    expect(new Set(due).size).toBe(due.length);
  });
  it('detects monthly subscriptions', () => {
    const acc = account();
    const c = category();
    const txs = ['2026-01-03', '2026-02-03', '2026-03-04'].map((d) =>
      tx({ transaction_type: 'expense', amount_paise: R(649), account_id: acc.id, category_id: c.id, merchant: 'Netflix', transaction_date: d }),
    );
    const r = detectRecurring(txs, '2026-03-20');
    expect(r).toHaveLength(1);
    expect(r[0].cadence).toBe('monthly');
    expect(r[0].next_expected).toBe('2026-04-04');
  });
});

describe('forecast', () => {
  it('uses current pace when there is no history and is clearly labelled', () => {
    const acc = account();
    const txs = [tx({ transaction_type: 'expense', amount_paise: R(1000), account_id: acc.id, transaction_date: '2026-04-05' })];
    const f = forecastMonth(txs, '2026-04-01', '2026-04-10');
    expect(f.basis_months).toBe(0);
    expect(f.projected_expenses_paise).toBe(R(3000)); // ₹100/day × 30
    expect(f.method).toMatch(/pace/);
  });
});

describe('CSV import validation', () => {
  const acc = account({ name: 'HDFC' });
  const food = category({ name: 'Food and Dining' });
  const coffee = category({ name: 'Coffee', parent_category_id: food.id });
  const unc = category({ name: 'Uncategorised' });
  const csv = [
    'Date,Description,Amount,Category,Account',
    '19/12/2026,Starbucks,-250,Coffee,HDFC',
    '20/12/2026,Salary,50000,,HDFC',
    '32/12/2026,Bad date,-10,,',
    '21/12/2026,No amount,abc,,',
    '19/12/2026,Starbucks,-250,Coffee,HDFC',
    '22/12/2026,Mystery,-99,Martian,Unknown Bank',
  ].join('\n');
  const parsed = parseCsv(csv);
  const mapping = guessMapping(parsed.headers);
  const rows = validateImport(parsed, {
    mapping, categories: [food, coffee, unc], accounts: [acc], defaultAccountId: acc.id, fallbackCategoryId: unc.id,
    timeZone: 'Asia/Kolkata', dateOrder: 'DMY', negativeIsExpense: true,
    existing: [],
  });
  it('maps columns automatically', () => {
    expect(mapping.date).toBe('Date');
    expect(mapping.amount).toBe('Amount');
    expect(mapping.category).toBe('Category');
  });
  it('validates dates and amounts', () => {
    expect(rows[0].valid).toBe(true);
    expect(rows[0].value).toMatchObject({ transaction_type: 'expense', amount_paise: R(250), category_id: coffee.id, transaction_date: '2026-12-19' });
    expect(rows[1].value?.transaction_type).toBe('income');
    expect(rows[2].valid).toBe(false);
    expect(rows[2].errors[0]).toMatch(/Invalid date/);
    expect(rows[3].valid).toBe(false);
    expect(rows[3].errors[0]).toMatch(/Invalid amount/);
  });
  it('detects in-file duplicates and excludes them by default', () => {
    expect(rows[4].duplicate).toBe('in-file');
    expect(rows[4].include).toBe(false);
  });
  it('falls back for unknown categories and accounts with warnings', () => {
    expect(rows[5].value?.category_id).toBe(unc.id);
    expect(rows[5].warnings.length).toBe(2);
  });
  it('detects duplicates against existing transactions', () => {
    const again = validateImport(parsed, {
      mapping, categories: [food, coffee, unc], accounts: [acc], defaultAccountId: acc.id, fallbackCategoryId: unc.id,
      timeZone: 'Asia/Kolkata', dateOrder: 'DMY', negativeIsExpense: true,
      existing: [{ transaction_date: '2026-12-19', amount_paise: R(250), description: 'Starbucks', merchant: null, transaction_type: 'expense' }],
    });
    expect(again[0].duplicate).toBe('existing');
  });
  it('summarises the import', () => {
    expect(summariseImport(rows)).toMatchObject({ total: 6, valid: 4, invalid: 2, duplicates: 1, selected: 3 });
  });
});

describe('balance history', () => {
  it('rewinds current balances to a past date', async () => {
    const { rewindBalances } = await import('./ledger');
    const bank = account({ opening_balance_paise: R(1000) });
    const txs = [
      tx({ transaction_type: 'income', amount_paise: R(500), account_id: bank.id, transaction_date: '2026-03-10' }),
      tx({ transaction_type: 'expense', amount_paise: R(200), account_id: bank.id, transaction_date: '2026-04-02' }),
    ];
    const current = computeAccountBalances([bank], txs);
    expect(current.get(bank.id)!.balance_paise).toBe(R(1300));
    expect(rewindBalances([bank], current, txs, '2026-03-31').get(bank.id)!.balance_paise).toBe(R(1500));
    expect(rewindBalances([bank], current, txs, '2026-03-01').get(bank.id)!.balance_paise).toBe(R(1000));
  });
});

describe('nested budgets', () => {
  it('excludes a child budget from totals when its parent is also budgeted', async () => {
    const { withoutNestedBudgets, summariseBudgets } = await import('./budgets');
    const food = category({ name: 'Food' });
    const coffee = category({ name: 'Coffee', parent_category_id: food.id });
    const acc = account();
    const bf = budget({ category_id: food.id, limit_paise: R(5000) });
    const bc = budget({ category_id: coffee.id, limit_paise: R(500) });
    const txs = [tx({ transaction_type: 'expense', amount_paise: R(400), account_id: acc.id, category_id: coffee.id })];
    const st = computeBudgetStatuses([bf, bc], [bf, bc], txs, [food, coffee]);
    const top = withoutNestedBudgets(st, [food, coffee]);
    expect(top).toHaveLength(1);
    expect(summariseBudgets(top).total_spent_paise).toBe(R(400));
    expect(summariseBudgets(top).total_limit_paise).toBe(R(5000));
  });
});
