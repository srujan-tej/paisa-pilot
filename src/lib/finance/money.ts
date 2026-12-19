/**
 * Money helpers. Stored values are always integer paise. Floats only appear when
 * parsing user input (immediately rounded to paise) and for percentages.
 */

export const PAISE_PER_RUPEE = 100;

/** Parse a rupee string like "₹1,25,000.50", "1250", "-80.5" into integer paise. Returns null if invalid. */
export function parseRupeesToPaise(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return Math.round(input * 100);
  }
  let s = input.trim();
  if (!s) return null;
  let negative = false;
  // Accounting negatives: (1,200.00)
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/₹|rs\.?|inr/gi, '').replace(/[,\s]/g, '');
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  // Trailing CR/DR markers used in some bank statements
  const drcr = s.match(/(cr|dr)$/i);
  if (drcr) s = s.slice(0, -2);
  if (!/^\d+(\.\d{0,2})?$|^\.\d{1,2}$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const paise = Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(paise)) return null;
  return negative ? -paise : paise;
}

/** Sum integer paise safely. */
export function sumPaise(values: Iterable<number>): number {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

/** Format an integer with Indian digit grouping: 1250000 -> "12,50,000". */
export function groupIndian(n: number): string {
  const s = Math.abs(Math.trunc(n)).toString();
  if (s.length <= 3) return s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
}

export interface FormatOptions {
  /** Show paise decimals. 'auto' shows them only when non-zero. */
  decimals?: 'auto' | 'always' | 'never';
  /** Prefix + for positive values */
  signed?: boolean;
  currency?: string;
  compact?: boolean;
}

const SYMBOLS: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'AED ', SGD: 'S$' };

export function currencySymbol(currency = 'INR') {
  return SYMBOLS[currency] ?? `${currency} `;
}

/** Format paise as rupees with Indian grouping: 12500000 -> "₹1,25,000". */
export function formatPaise(paise: number, opts: FormatOptions = {}): string {
  const { decimals = 'auto', signed = false, currency = 'INR', compact = false } = opts;
  const sym = currencySymbol(currency);
  const neg = paise < 0;
  const abs = Math.abs(paise);
  const sign = neg ? '-' : signed && paise > 0 ? '+' : '';
  if (compact && abs >= 100_000_00) {
    // ≥ ₹1 lakh
    if (abs >= 1_00_00_000_00) return `${sign}${sym}${trimZero(abs / 1_00_00_000_00)} Cr`;
    return `${sign}${sym}${trimZero(abs / 1_00_000_00)} L`;
  }
  if (compact && abs >= 1_000_00) return `${sign}${sym}${trimZero(abs / 1_000_00)}k`;
  const rupees = Math.floor(abs / 100);
  const p = abs % 100;
  const showDec = decimals === 'always' || (decimals === 'auto' && p !== 0);
  return `${sign}${sym}${groupIndian(rupees)}${showDec ? '.' + p.toString().padStart(2, '0') : ''}`;
}

function trimZero(n: number) {
  return (Math.round(n * 10) / 10).toString();
}

/** Paise -> rupee string for form inputs, e.g. 15050 -> "150.5". */
export function paiseToInput(paise: number): string {
  const neg = paise < 0;
  const abs = Math.abs(paise);
  const r = Math.floor(abs / 100);
  const p = abs % 100;
  return `${neg ? '-' : ''}${r}${p ? '.' + p.toString().padStart(2, '0').replace(/0$/, '') : ''}`;
}

/** Percentage with one decimal place, computed from integers. Returns null when the base is 0. */
export function percentOf(part: number, whole: number): number | null {
  if (whole === 0) return null;
  return Math.round((part * 1000) / whole) / 10;
}

/** Percentage change from `prev` to `curr`. null when prev is 0. */
export function percentChange(curr: number, prev: number): number | null {
  if (prev === 0) return null;
  return Math.round(((curr - prev) * 1000) / Math.abs(prev)) / 10;
}

export function formatPercent(p: number | null, opts: { signed?: boolean } = {}): string {
  if (p === null || !Number.isFinite(p)) return '—';
  const v = Math.round(p * 10) / 10;
  const str = Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1);
  return `${opts.signed && v > 0 ? '+' : ''}${str}%`;
}
