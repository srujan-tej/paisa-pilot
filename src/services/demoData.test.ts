import { describe, expect, it } from 'vitest';
import { generateDemoState } from './demoData';
import { computeAccountBalances } from '@/lib/finance/ledger';
import { budgetsForMonth, computeBudgetStatuses } from '@/lib/finance/budgets';

describe('demo data', () => {
  for (const today of ['2026-12-19', '2027-02-28', '2028-02-29', '2027-01-01']) {
    it(`is internally consistent (${today})`, () => {
      const s = generateDemoState(today);
      expect(s.transactions.length).toBeGreaterThan(200);
      expect(s.transactions.every((t) => Number.isSafeInteger(t.amount_paise) && t.amount_paise > 0 && t.transaction_date <= today)).toBe(true);
      const bal = computeAccountBalances(s.accounts, s.transactions);
      for (const a of s.accounts.filter((x) => x.account_type !== 'credit_card')) expect(bal.get(a.id)!.balance_paise).toBeGreaterThanOrEqual(0);
      const st = computeBudgetStatuses(budgetsForMonth(s.budgets, today), s.budgets, s.transactions, s.categories);
      expect(st.length).toBeGreaterThan(5);
      expect(s.recurring.length).toBeGreaterThan(0);
    });
  }
});
