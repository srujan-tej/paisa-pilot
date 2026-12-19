/**
 * CSV import (parse → map columns → validate → detect duplicates → preview) and export.
 * Nothing is written until the user confirms the preview.
 */
import Papa from 'papaparse';
import type { Account, Category, ISODate, Transaction, TransactionType, UUID } from '@/types/domain';
import { parseFlexibleDate } from './dates';
import { parseRupeesToPaise } from './money';

export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
  errors: string[];
}

export function parseCsv(text: string): ParsedCsv {
  const res = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim(),
  });
  return {
    headers: (res.meta.fields ?? []).filter(Boolean),
    rows: res.data,
    errors: res.errors.slice(0, 20).map((e) => `Row ${(e.row ?? 0) + 2}: ${e.message}`),
  };
}

export type ImportField =
  | 'date'
  | 'amount'
  | 'debit'
  | 'credit'
  | 'type'
  | 'category'
  | 'subcategory'
  | 'account'
  | 'merchant'
  | 'description'
  | 'notes'
  | 'payment_method'
  | 'tags';

export const IMPORT_FIELDS: { key: ImportField; label: string; hint: string }[] = [
  { key: 'date', label: 'Date', hint: 'Required' },
  { key: 'amount', label: 'Amount', hint: 'Signed or positive; or use Debit/Credit' },
  { key: 'debit', label: 'Debit (money out)', hint: 'Bank statement style' },
  { key: 'credit', label: 'Credit (money in)', hint: 'Bank statement style' },
  { key: 'type', label: 'Type', hint: 'expense / income / transfer / refund' },
  { key: 'category', label: 'Category', hint: 'Matched by name' },
  { key: 'subcategory', label: 'Subcategory', hint: 'Optional' },
  { key: 'account', label: 'Account', hint: 'Matched by name' },
  { key: 'merchant', label: 'Merchant', hint: '' },
  { key: 'description', label: 'Description', hint: '' },
  { key: 'notes', label: 'Notes', hint: '' },
  { key: 'payment_method', label: 'Payment method', hint: '' },
  { key: 'tags', label: 'Tags', hint: 'Separated by ; or |' },
];

export type ColumnMapping = Partial<Record<ImportField, string>>;

const GUESSES: Record<ImportField, RegExp> = {
  date: /^(date|txn ?date|transaction ?date|value ?date|posted)/i,
  amount: /^(amount|amt|value|inr|rs)/i,
  debit: /^(debit|withdrawal|dr|money out|paid out)/i,
  credit: /^(credit|deposit|cr|money in|paid in)/i,
  type: /^(type|transaction ?type|kind)$/i,
  category: /^(category|cat)$/i,
  subcategory: /^(sub ?category|subcat)/i,
  account: /^(account|account ?name|wallet|source)$/i,
  merchant: /^(merchant|payee|shop|vendor|store)/i,
  description: /^(description|narration|details|particulars|memo|remarks)/i,
  notes: /^(notes?|comment)/i,
  payment_method: /^(payment ?method|mode|method)/i,
  tags: /^(tags?|labels?)$/i,
};

export function guessMapping(headers: string[]): ColumnMapping {
  const m: ColumnMapping = {};
  const used = new Set<string>();
  for (const f of Object.keys(GUESSES) as ImportField[]) {
    const h = headers.find((x) => !used.has(x) && GUESSES[f].test(x.trim()));
    if (h) {
      m[f] = h;
      used.add(h);
    }
  }
  return m;
}

export interface ImportOptions {
  mapping: ColumnMapping;
  categories: Category[];
  accounts: Account[];
  defaultAccountId: UUID;
  fallbackCategoryId: UUID | null;
  timeZone: string;
  dateOrder: 'DMY' | 'MDY';
  /** When only a signed amount column exists: are negative numbers expenses? */
  negativeIsExpense: boolean;
  existing: Pick<Transaction, 'transaction_date' | 'amount_paise' | 'description' | 'merchant' | 'transaction_type'>[];
}

export interface ImportRow {
  rowNumber: number; // 1-based data row (header = row 1, so first data row = 2)
  raw: Record<string, string>;
  valid: boolean;
  errors: string[];
  warnings: string[];
  duplicate: 'none' | 'existing' | 'in-file';
  include: boolean;
  value?: {
    transaction_type: Extract<TransactionType, 'expense' | 'income' | 'refund'>;
    amount_paise: number;
    transaction_date: ISODate;
    category_id: UUID | null;
    account_id: UUID;
    merchant: string | null;
    description: string | null;
    notes: string | null;
    payment_method: Transaction['payment_method'];
    tags: string[];
  };
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

export function dedupeKey(t: { transaction_date: string; amount_paise: number; description: string | null; merchant: string | null; transaction_type: string }) {
  return `${t.transaction_date}|${t.amount_paise}|${t.transaction_type}|${norm(t.merchant || t.description)}`;
}

type ImportableType = 'expense' | 'income' | 'refund';

function parseType(raw: string): ImportableType | null {
  const s = norm(raw);
  if (!s) return null;
  if (/^(expense|exp|debit|dr|spend|out|withdrawal)/.test(s)) return 'expense';
  if (/^(income|inc|credit|cr|salary|in|deposit)/.test(s)) return 'income';
  if (/^(refund|reversal|cashback)/.test(s)) return 'refund';
  return null;
}

const PAYMENT_METHODS: Record<string, Transaction['payment_method']> = {
  cash: 'cash', upi: 'upi', 'debit card': 'debit_card', debit_card: 'debit_card', 'credit card': 'credit_card', credit_card: 'credit_card',
  netbanking: 'net_banking', 'net banking': 'net_banking', net_banking: 'net_banking', wallet: 'wallet',
};

export function validateImport(parsed: ParsedCsv, opts: ImportOptions): ImportRow[] {
  const { mapping: m } = opts;
  const get = (row: Record<string, string>, f: ImportField) => (m[f] ? (row[m[f]!] ?? '').trim() : '');
  const catByName = new Map<string, Category>();
  for (const c of opts.categories) {
    const key = norm(c.name);
    // Prefer non-archived and leaf matches
    if (!catByName.has(key) || (catByName.get(key)!.is_archived && !c.is_archived)) catByName.set(key, c);
  }
  const accByName = new Map(opts.accounts.map((a) => [norm(a.name), a]));
  const existingKeys = new Set(opts.existing.map(dedupeKey));
  const seen = new Set<string>();

  return parsed.rows.map((raw, i) => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const rowNumber = i + 2;

    const dateRaw = get(raw, 'date');
    const date = dateRaw ? parseFlexibleDate(dateRaw, opts.timeZone, opts.dateOrder) : null;
    if (!dateRaw) errors.push('Missing date');
    else if (!date) errors.push(`Invalid date "${dateRaw}"`);

    let amount: number | null = null;
    let type = parseType(get(raw, 'type'));
    const debit = m.debit ? parseRupeesToPaise(get(raw, 'debit') || '0') : null;
    const credit = m.credit ? parseRupeesToPaise(get(raw, 'credit') || '0') : null;
    if ((m.debit || m.credit) && (debit || credit)) {
      if (debit === null || credit === null) errors.push('Invalid debit/credit amount');
      else if (debit && credit) errors.push('Both debit and credit are filled');
      else if (debit) {
        amount = Math.abs(debit);
        type = type ?? 'expense';
      } else if (credit) {
        amount = Math.abs(credit);
        type = type ?? 'income';
      }
    } else if (m.amount) {
      const a = parseRupeesToPaise(get(raw, 'amount'));
      if (a === null) errors.push(`Invalid amount "${get(raw, 'amount')}"`);
      else {
        amount = Math.abs(a);
        if (!type) type = a < 0 ? (opts.negativeIsExpense ? 'expense' : 'income') : opts.negativeIsExpense ? 'income' : 'expense';
      }
    } else {
      errors.push('No amount column mapped');
    }
    if (amount === 0) errors.push('Amount is zero');
    if (!type) type = 'expense';

    const rawType = norm(get(raw, 'type'));
    if (rawType.startsWith('transfer')) errors.push('Transfers cannot be imported from CSV — add them with the transfer form');

    // Category: prefer subcategory, then category
    let category_id: UUID | null = null;
    const sub = get(raw, 'subcategory');
    const cat = get(raw, 'category');
    const match = (sub && catByName.get(norm(sub))) || (cat && catByName.get(norm(cat)));
    if (match) {
      category_id = match.id;
      if (match.is_archived) warnings.push(`Category "${match.name}" is archived`);
    } else {
      category_id = opts.fallbackCategoryId;
      if (sub || cat) warnings.push(`Unknown category "${sub || cat}" — will use fallback`);
    }

    let account_id = opts.defaultAccountId;
    const accName = get(raw, 'account');
    if (accName) {
      const a = accByName.get(norm(accName));
      if (a) account_id = a.id;
      else warnings.push(`Unknown account "${accName}" — will use default`);
    }

    const tagsRaw = get(raw, 'tags');
    const pm = PAYMENT_METHODS[norm(get(raw, 'payment_method'))] ?? null;
    const valid = errors.length === 0 && amount !== null && !!date;
    const value = valid
      ? {
          transaction_type: type,
          amount_paise: amount!,
          transaction_date: date!,
          category_id,
          account_id,
          merchant: get(raw, 'merchant') || null,
          description: get(raw, 'description') || null,
          notes: get(raw, 'notes') || null,
          payment_method: pm,
          tags: tagsRaw ? tagsRaw.split(/[;|]/).map((t) => t.trim()).filter(Boolean) : [],
        }
      : undefined;

    let duplicate: ImportRow['duplicate'] = 'none';
    if (value) {
      const key = dedupeKey(value);
      if (existingKeys.has(key)) duplicate = 'existing';
      else if (seen.has(key)) duplicate = 'in-file';
      seen.add(key);
    }
    return { rowNumber, raw, valid, errors, warnings, duplicate, include: valid && duplicate === 'none', value };
  });
}

export function summariseImport(rows: ImportRow[]) {
  return {
    total: rows.length,
    valid: rows.filter((r) => r.valid).length,
    invalid: rows.filter((r) => !r.valid).length,
    duplicates: rows.filter((r) => r.duplicate !== 'none').length,
    selected: rows.filter((r) => r.include).length,
    warnings: rows.filter((r) => r.warnings.length).length,
  };
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export function toCsv(rows: Record<string, string | number | boolean | null | undefined>[], columns?: string[]): string {
  const cols = columns ?? (rows[0] ? Object.keys(rows[0]) : []);
  return Papa.unparse({ fields: cols, data: rows.map((r) => cols.map((c) => r[c] ?? '')) });
}

export function paiseToCsvAmount(p: number) {
  const neg = p < 0;
  const abs = Math.abs(p);
  return `${neg ? '-' : ''}${Math.floor(abs / 100)}.${(abs % 100).toString().padStart(2, '0')}`;
}
