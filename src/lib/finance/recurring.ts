import type { ISODate, RecurringFrequency, RecurringTransaction } from '@/types/domain';
import { addDays, addMonths, parseISODate, makeDate, daysInMonth } from './dates';

/** Advance a due date by one interval. Monthly/yearly clamp to month length (31 Jan → 28/29 Feb). */
export function advanceDueDate(date: ISODate, frequency: RecurringFrequency, interval = 1): ISODate {
  switch (frequency) {
    case 'daily':
      return addDays(date, interval);
    case 'weekly':
      return addDays(date, 7 * interval);
    case 'monthly':
      return addMonths(date, interval);
    case 'yearly': {
      const { y, m, day } = parseISODate(date);
      const ny = y + interval;
      return makeDate(ny, m, Math.min(day, daysInMonth(ny, m)));
    }
  }
}

/** All occurrences due on or before `today` (capped to avoid runaway loops). */
export function dueOccurrences(r: Pick<RecurringTransaction, 'next_due_date' | 'frequency' | 'interval_count' | 'end_date' | 'is_active'>, today: ISODate, cap = 24): ISODate[] {
  if (!r.is_active) return [];
  const out: ISODate[] = [];
  let d = r.next_due_date;
  while (d <= today && out.length < cap) {
    if (r.end_date && d > r.end_date) break;
    out.push(d);
    d = advanceDueDate(d, r.frequency, r.interval_count);
  }
  return out;
}

export const FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
};

/** Approximate monthly cost of a schedule, for recurring-share calculations. */
export function monthlyEquivalentPaise(r: Pick<RecurringTransaction, 'amount_paise' | 'frequency' | 'interval_count'>): number {
  const per = r.interval_count || 1;
  switch (r.frequency) {
    case 'daily':
      return Math.round((r.amount_paise * 30) / per);
    case 'weekly':
      return Math.round((r.amount_paise * 52) / 12 / per);
    case 'monthly':
      return Math.round(r.amount_paise / per);
    case 'yearly':
      return Math.round(r.amount_paise / 12 / per);
  }
}

/**
 * Detected patterns that aren't already covered by a schedule (same category and amount within 15%,
 * or the same name). Prevents counting rent twice when it is both scheduled and detected.
 */
export function unscheduledPatterns<T extends { label: string; category_id: string | null; typical_amount_paise: number }>(
  detected: T[],
  schedules: Pick<RecurringTransaction, 'description' | 'merchant' | 'category_id' | 'amount_paise' | 'is_active'>[],
): T[] {
  return detected.filter(
    (d) =>
      !schedules.some(
        (s) =>
          s.description.toLowerCase() === d.label.toLowerCase() ||
          (s.merchant ?? '').toLowerCase() === d.label.toLowerCase() ||
          (s.category_id === d.category_id && Math.abs(s.amount_paise - d.typical_amount_paise) <= s.amount_paise * 0.15),
      ),
  );
}
