/**
 * Client-side mirror of public.evaluate_budget_alerts (used in demo mode).
 * Fires each threshold once per budget period; one notification per change (highest crossed).
 */
import type { AppNotification, Budget, BudgetAlertEvent, Category, ISODate, NotificationPreferences, Transaction } from '@/types/domain';
import { alertCopy, computeBudgetStatuses, evaluateThresholdCrossings } from '@/lib/finance/budgets';
import { formatPaise } from '@/lib/finance/money';
import { nowIso, uuid } from './queryUtils';

export interface AlertState {
  budgets: Budget[];
  transactions: Transaction[];
  categories: Category[];
  alertEvents: BudgetAlertEvent[];
  notifications: AppNotification[];
  prefs: NotificationPreferences;
}

export function evaluateAlerts(state: AlertState, dates: ISODate[]): { events: BudgetAlertEvent[]; notifications: AppNotification[] } {
  const affected = state.budgets.filter((b) => !b.is_paused && dates.some((d) => d >= b.period_start && d <= b.period_end));
  if (!affected.length) return { events: [], notifications: [] };
  const statuses = computeBudgetStatuses(affected, state.budgets, state.transactions, state.categories);
  const events: BudgetAlertEvent[] = [];
  const notifications: AppNotification[] = [];
  for (const s of statuses) {
    if (s.effective_limit_paise <= 0) continue;
    const fired = state.alertEvents.filter((e) => e.budget_id === s.budget.id).map((e) => e.threshold_percentage);
    const d = evaluateThresholdCrossings(state.prefs.alert_thresholds, fired, s.spent_paise, s.effective_limit_paise);
    for (const t of d.record) events.push({ id: uuid(), budget_id: s.budget.id, threshold_percentage: t, triggered_at: nowIso() });
    if (d.notify !== null && state.prefs.in_app_enabled) {
      const copy = alertCopy(
        d.notify,
        s.category?.name ?? 'Budget',
        formatPaise(s.spent_paise),
        formatPaise(s.effective_limit_paise),
        formatPaise(s.overspent_paise),
      );
      notifications.push({
        id: uuid(),
        category_id: s.budget.category_id,
        budget_id: s.budget.id,
        notification_type: copy.type,
        title: copy.title,
        message: copy.message,
        threshold_percentage: d.notify,
        is_read: false,
        created_at: nowIso(),
      });
    }
  }
  return { events, notifications };
}
