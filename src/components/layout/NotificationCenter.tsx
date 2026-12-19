import { useMemo, useState } from 'react';
import { Bell, CalendarClock, CheckCheck, FileText, Trash2, TriangleAlert, CircleAlert, Info } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useDeleteNotification, useMarkNotificationsRead, useNotificationPrefs, useNotifications, useProfile, useRecurring } from '@/hooks/queries';
import { usePeriod } from '@/contexts/PeriodContext';
import { dueOccurrences } from '@/lib/finance/recurring';
import { addMonths, formatDate, formatMonth, parseISODate, startOfMonth } from '@/lib/finance/dates';
import { formatPaise } from '@/lib/finance/money';
import { Sheet } from '@/components/ui/overlays';
import { Badge, Button, EmptyState } from '@/components/ui/primitives';
import { cn } from '@/utils/cn';

function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** Reminders derived on the client (not stored): recurring payments due, monthly report ready. */
export function useReminders() {
  const { today } = usePeriod();
  const rec = useRecurring();
  const prefs = useNotificationPrefs();
  const profile = useProfile();
  return useMemo(() => {
    const out: { id: string; title: string; message: string; kind: 'recurring' | 'report'; to: string }[] = [];
    if (prefs.data?.recurring_reminders !== false) {
      for (const r of rec.data ?? []) {
        if (!r.remind) continue;
        const due = dueOccurrences(r, today, 3);
        if (due.length)
          out.push({
            id: `rec-${r.id}-${due[0]}`,
            kind: 'recurring',
            title: `${r.description} is due`,
            message: `${formatPaise(r.amount_paise)} · due ${formatDate(due[0], 'dd MMM')}${due.length > 1 ? ` (+${due.length - 1} more)` : ''}`,
            to: '/budgets?tab=recurring',
          });
      }
    }
    if ((prefs.data?.monthly_report_reminder ?? profile.data?.monthly_report_reminder) !== false && parseISODate(today).day <= 5) {
      const last = addMonths(startOfMonth(today), -1);
      out.push({ id: `report-${last}`, kind: 'report', title: `Your ${formatMonth(last)} report is ready`, message: 'See how the month went and what changed.', to: `/reports?month=${last.slice(0, 7)}` });
    }
    return out;
  }, [rec.data, prefs.data, profile.data, today]);
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const notes = useNotifications();
  const reminders = useReminders();
  const unread = (notes.data ?? []).filter((n) => !n.is_read).length + reminders.length;
  return (
    <>
      <Button variant="ghost" size="icon" onClick={() => setOpen(true)} aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`} className="relative">
        <Bell />
        {unread > 0 && (
          <span className="num absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white">{unread > 9 ? '9+' : unread}</span>
        )}
      </Button>
      <NotificationSheet open={open} onOpenChange={setOpen} />
    </>
  );
}

function NotificationSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const notes = useNotifications();
  const reminders = useReminders();
  const mark = useMarkNotificationsRead();
  const del = useDeleteNotification();
  const nav = useNavigate();
  const list = notes.data ?? [];
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Notifications">
      <div className="flex items-center justify-between px-5 py-3">
        <p className="text-[12.5px] text-fg-muted">Budget alerts fire once per threshold each period.</p>
        <Button size="sm" variant="ghost" onClick={() => mark.mutate('all')} disabled={!list.some((n) => !n.is_read)}>
          <CheckCheck /> Mark all read
        </Button>
      </div>
      {reminders.length > 0 && (
        <div className="px-3 pb-2">
          <p className="px-2 pb-1 text-[11.5px] font-semibold tracking-wide text-fg-subtle uppercase">Reminders</p>
          {reminders.map((r) => (
            <button
              key={r.id}
              onClick={() => {
                onOpenChange(false);
                nav(r.to);
              }}
              className="flex w-full items-start gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-surface-2"
            >
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-info-soft text-info">
                {r.kind === 'recurring' ? <CalendarClock className="size-4" /> : <FileText className="size-4" />}
              </span>
              <span className="min-w-0">
                <span className="block text-[13.5px] font-medium">{r.title}</span>
                <span className="block text-[12.5px] text-fg-muted">{r.message}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="px-3 pb-6">
        <p className="px-2 pb-1 text-[11.5px] font-semibold tracking-wide text-fg-subtle uppercase">Alert history</p>
        {list.length === 0 ? (
          <EmptyState icon={<Bell />} title="No alerts yet" description="You'll see budget alerts here as you approach your limits." />
        ) : (
          list.map((n) => {
            const t = n.threshold_percentage ?? 0;
            const Icon = n.notification_type === 'budget_exceeded' ? CircleAlert : t >= 70 ? TriangleAlert : Info;
            const tone = n.notification_type === 'budget_exceeded' || t >= 100 ? 'bg-danger-soft text-danger' : t >= 70 ? 'bg-warning-soft text-warning' : 'bg-info-soft text-info';
            return (
              <div key={n.id} className={cn('group flex items-start gap-3 rounded-xl px-2 py-2.5 hover:bg-surface-2', !n.is_read && 'bg-surface-2/60')}>
                <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', tone)}>
                  <Icon className="size-4" />
                </span>
                <button
                  className="min-w-0 flex-1 text-left"
                  onClick={() => {
                    if (!n.is_read) mark.mutate([n.id]);
                    if (n.category_id) {
                      onOpenChange(false);
                      nav(`/transactions?category=${n.category_id}`);
                    }
                  }}
                >
                  <span className="flex items-center gap-2 text-[13.5px] font-medium">
                    {n.title}
                    {!n.is_read && <Badge tone="info">New</Badge>}
                  </span>
                  <span className="block text-[12.5px] text-fg-muted">{n.message}</span>
                  <span className="block text-[11.5px] text-fg-subtle">{timeAgo(n.created_at)}</span>
                </button>
                <Button variant="ghost" size="icon-sm" className="opacity-0 group-hover:opacity-100 focus:opacity-100" aria-label="Delete notification" onClick={() => del.mutate(n.id)}>
                  <Trash2 />
                </Button>
              </div>
            );
          })
        )}
      </div>
    </Sheet>
  );
}
