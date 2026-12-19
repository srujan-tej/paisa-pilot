import type { Account, Category, Transaction } from '@/types/domain';
import type { PagedTransactions, TransactionQuery } from './repository';
import { parseRupeesToPaise } from '@/lib/finance/money';

export function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  // RFC4122 v4 fallback
  const b = new Uint8Array(16);
  (globalThis.crypto ?? { getRandomValues: (a: Uint8Array) => a.map(() => Math.floor(Math.random() * 256)) }).getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const nowIso = () => new Date().toISOString();

/** In-memory implementation of the transaction search; mirrors the Supabase query semantics. */
export function filterTransactions(
  rows: Transaction[],
  q: Omit<TransactionQuery, 'page' | 'pageSize'>,
  categories: Category[],
  accounts: Account[],
): Transaction[] {
  const s = q.search?.trim().toLowerCase();
  let matchCat = new Set<string>();
  let matchAcc = new Set<string>();
  let amount: number | null = null;
  if (s) {
    matchCat = new Set(categories.filter((c) => c.name.toLowerCase().includes(s)).map((c) => c.id));
    matchAcc = new Set(accounts.filter((a) => a.name.toLowerCase().includes(s)).map((a) => a.id));
    const p = parseRupeesToPaise(s);
    amount = p !== null && p > 0 ? p : null;
  }
  const catSet = q.categoryIds?.length ? new Set(q.categoryIds) : null;
  const typeSet = q.types?.length ? new Set(q.types) : null;
  const out = rows.filter((t) => {
    if (q.from && t.transaction_date < q.from) return false;
    if (q.to && t.transaction_date > q.to) return false;
    if (catSet && !(t.category_id && catSet.has(t.category_id))) return false;
    if (q.accountId && t.account_id !== q.accountId && t.transfer_to_account_id !== q.accountId) return false;
    if (typeSet && !typeSet.has(t.transaction_type)) return false;
    if (q.minPaise != null && Math.abs(t.amount_paise) < q.minPaise) return false;
    if (q.maxPaise != null && Math.abs(t.amount_paise) > q.maxPaise) return false;
    if (s) {
      const hay = `${t.description ?? ''} ${t.merchant ?? ''} ${t.notes ?? ''} ${t.tags.join(' ')}`.toLowerCase();
      const hit =
        hay.includes(s) ||
        (t.category_id !== null && matchCat.has(t.category_id)) ||
        matchAcc.has(t.account_id) ||
        (t.transfer_to_account_id !== null && matchAcc.has(t.transfer_to_account_id)) ||
        (amount !== null && Math.abs(t.amount_paise) === amount);
      if (!hit) return false;
    }
    return true;
  });
  return sortTransactions(out, q.sort ?? 'date_desc');
}

export function sortTransactions(rows: Transaction[], sort: TransactionQuery['sort'] = 'date_desc') {
  const byDate = (a: Transaction, b: Transaction) =>
    a.transaction_date.localeCompare(b.transaction_date) || a.created_at.localeCompare(b.created_at);
  const cmp: Record<NonNullable<TransactionQuery['sort']>, (a: Transaction, b: Transaction) => number> = {
    date_desc: (a, b) => byDate(b, a),
    date_asc: byDate,
    amount_desc: (a, b) => Math.abs(b.amount_paise) - Math.abs(a.amount_paise) || byDate(b, a),
    amount_asc: (a, b) => Math.abs(a.amount_paise) - Math.abs(b.amount_paise) || byDate(b, a),
  };
  return [...rows].sort(cmp[sort]);
}

export function paginate(rows: Transaction[], page: number, pageSize: number): PagedTransactions {
  return { rows: rows.slice(page * pageSize, (page + 1) * pageSize), total: rows.length };
}
