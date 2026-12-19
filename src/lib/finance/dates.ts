/**
 * Timezone-aware calendar helpers. Calendar dates are `YYYY-MM-DD` strings that
 * represent a day in the user's timezone (default Asia/Kolkata). All arithmetic
 * on them is done in UTC so it is independent of the machine's local timezone.
 */
import type { DateRange, ISODate } from '@/types/domain';

export const DEFAULT_TZ = 'Asia/Kolkata';

const pad = (n: number) => n.toString().padStart(2, '0');

/** The calendar date of an instant in a timezone. */
export function toLocalDate(instant: Date | string | number, timeZone = DEFAULT_TZ): ISODate {
  const d = instant instanceof Date ? instant : new Date(instant);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function todayInTz(timeZone = DEFAULT_TZ, now: Date = new Date()): ISODate {
  return toLocalDate(now, timeZone);
}

export function parseISODate(d: ISODate): { y: number; m: number; day: number } {
  const [y, m, day] = d.split('-').map(Number);
  return { y, m, day };
}

export function isValidISODate(d: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const { y, m, day } = parseISODate(d);
  if (m < 1 || m > 12 || day < 1) return false;
  return day <= daysInMonth(y, m);
}

export function makeDate(y: number, m: number, day: number): ISODate {
  return `${y.toString().padStart(4, '0')}-${pad(m)}-${pad(day)}`;
}

export function isLeapYear(y: number) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** m is 1-12 */
export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function toUTC(d: ISODate) {
  const { y, m, day } = parseISODate(d);
  return Date.UTC(y, m - 1, day);
}
function fromUTC(ms: number): ISODate {
  const d = new Date(ms);
  return makeDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function addDays(d: ISODate, n: number): ISODate {
  return fromUTC(toUTC(d) + n * 86_400_000);
}

/** Add months, clamping the day to the target month's length (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(d: ISODate, n: number): ISODate {
  const { y, m, day } = parseISODate(d);
  const idx = y * 12 + (m - 1) + n;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  return makeDate(ny, nm, Math.min(day, daysInMonth(ny, nm)));
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(a) - toUTC(b)) / 86_400_000);
}

/** 0 = Sunday … 6 = Saturday */
export function dayOfWeek(d: ISODate): number {
  return new Date(toUTC(d)).getUTCDay();
}

export function isWeekend(d: ISODate) {
  const w = dayOfWeek(d);
  return w === 0 || w === 6;
}

export function startOfMonth(d: ISODate): ISODate {
  const { y, m } = parseISODate(d);
  return makeDate(y, m, 1);
}

export function endOfMonth(d: ISODate): ISODate {
  const { y, m } = parseISODate(d);
  return makeDate(y, m, daysInMonth(y, m));
}

export function monthRange(d: ISODate): DateRange {
  return { from: startOfMonth(d), to: endOfMonth(d) };
}

/** Month key `YYYY-MM` */
export function monthKey(d: ISODate): string {
  return d.slice(0, 7);
}

export function monthKeyToDate(key: string): ISODate {
  return `${key}-01`;
}

export function inRange(d: ISODate, r: DateRange) {
  return d >= r.from && d <= r.to;
}

export function rangeDays(r: DateRange): number {
  return diffDays(r.to, r.from) + 1;
}

export function eachDay(r: DateRange): ISODate[] {
  const out: ISODate[] = [];
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Monday-start week key (the Monday's date). */
export function weekStart(d: ISODate): ISODate {
  const w = dayOfWeek(d);
  return addDays(d, -((w + 6) % 7));
}

/**
 * Days remaining in the month including `today`. If `today` is outside the month,
 * returns the full month length for future months and 0 for past months.
 */
export function daysRemainingInMonth(today: ISODate, monthDate: ISODate = today): number {
  const r = monthRange(monthDate);
  if (today < r.from) return rangeDays(r);
  if (today > r.to) return 0;
  return diffDays(r.to, today) + 1;
}

/**
 * The equivalent range in the previous month for "same point last month" comparisons.
 * E.g. 1–19 Dec -> 1–19 Nov; 1–31 Mar -> 1–28/29 Feb (clamped).
 */
export function samePeriodPreviousMonth(r: DateRange): DateRange {
  const prevFrom = addMonths(r.from, -1);
  const prevMonthEnd = endOfMonth(prevFrom);
  const { day } = parseISODate(r.to);
  const { y, m } = parseISODate(prevFrom);
  const to = makeDate(y, m, Math.min(day, daysInMonth(y, m)));
  return { from: prevFrom, to: to > prevMonthEnd ? prevMonthEnd : to };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const dayName = (w: number) => DAYS[w];

export function formatMonth(d: ISODate, long = true): string {
  const { y, m } = parseISODate(d);
  return `${(long ? MONTHS_LONG : MONTHS)[m - 1]} ${y}`;
}

export function formatDate(d: ISODate, fmt: string = 'dd MMM yyyy'): string {
  const { y, m, day } = parseISODate(d);
  switch (fmt) {
    case 'dd/MM/yyyy':
      return `${pad(day)}/${pad(m)}/${y}`;
    case 'yyyy-MM-dd':
      return d;
    case 'dd MMM':
      return `${pad(day)} ${MONTHS[m - 1]}`;
    default:
      return `${pad(day)} ${MONTHS[m - 1]} ${y}`;
  }
}

export function formatShortDay(d: ISODate) {
  const { day, m } = parseISODate(d);
  return `${day} ${MONTHS[m - 1]}`;
}

/**
 * Parse common date formats used in Indian bank exports and spreadsheets.
 * Supports YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, DD/MM/YY, DD MMM YYYY,
 * DD-MMM-YY and full ISO timestamps (converted to the timezone's calendar date).
 */
export function parseFlexibleDate(raw: string, timeZone = DEFAULT_TZ, order: 'DMY' | 'MDY' = 'DMY'): ISODate | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return isValidISODate(s) ? s : null;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) {
    const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
    if (hasZone) {
      const t = Date.parse(s);
      return Number.isNaN(t) ? null : toLocalDate(new Date(t), timeZone);
    }
    const datePart = s.slice(0, 10);
    return isValidISODate(datePart) ? datePart : null;
  }
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  if (m) {
    let a = Number(m[1]);
    let b = Number(m[2]);
    if (order === 'MDY') [a, b] = [b, a];
    let y = Number(m[3]);
    if (m[3].length === 2) y += y >= 70 ? 1900 : 2000;
    const d = makeDate(y, b, a);
    return isValidISODate(d) ? d : null;
  }
  m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3,9})[\s-,]+(\d{2}|\d{4})$/);
  if (m) {
    const mi = MONTHS.findIndex((x) => x.toLowerCase() === m![2].slice(0, 3).toLowerCase());
    if (mi < 0) return null;
    let y = Number(m[3]);
    if (m[3].length === 2) y += 2000;
    const d = makeDate(y, mi + 1, Number(m[1]));
    return isValidISODate(d) ? d : null;
  }
  return null;
}
