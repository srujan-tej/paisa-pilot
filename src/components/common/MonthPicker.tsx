import { useState } from 'react';
import { CalendarRange, ChevronLeft, ChevronRight } from 'lucide-react';
import * as Popover from '@radix-ui/react-popover';
import { usePeriod } from '@/contexts/PeriodContext';
import { formatDate, formatMonth, isValidISODate, startOfMonth } from '@/lib/finance/dates';
import { Button, Input } from '@/components/ui/primitives';

export function MonthPicker({ allowCustom = true }: { allowCustom?: boolean }) {
  const { month, custom, shiftMonth, setMonth, setCustom, today, isCurrentMonth } = usePeriod();
  const [from, setFrom] = useState(custom?.from ?? month);
  const [to, setTo] = useState(custom?.to ?? today);
  const [open, setOpen] = useState(false);
  const label = custom ? `${formatDate(custom.from, 'dd MMM')} – ${formatDate(custom.to)}` : formatMonth(month);
  const valid = isValidISODate(from) && isValidISODate(to) && from <= to;
  return (
    <div className="flex items-center gap-1">
      <Button variant="ghost" size="icon-sm" onClick={() => shiftMonth(-1)} aria-label="Previous month">
        <ChevronLeft />
      </Button>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <button className="min-w-[8.5rem] rounded-lg px-2 py-1 text-center text-[14px] font-semibold tracking-tight hover:bg-surface-2" aria-label="Choose period">
            {label}
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content sideOffset={6} className="z-50 w-72 rounded-2xl border border-border bg-surface p-4 shadow-pop">
            <p className="mb-2 text-[12px] font-medium tracking-wide text-fg-subtle uppercase">Month</p>
            <Input
              type="month"
              value={month.slice(0, 7)}
              onChange={(e) => {
                if (e.target.value) {
                  setMonth(`${e.target.value}-01`);
                  setOpen(false);
                }
              }}
            />
            {allowCustom && (
              <>
                <p className="mt-4 mb-2 text-[12px] font-medium tracking-wide text-fg-subtle uppercase">Custom range</p>
                <div className="grid grid-cols-2 gap-2">
                  <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
                  <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" />
                </div>
                <div className="mt-3 flex gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!valid}
                    onClick={() => {
                      setCustom({ from, to });
                      setOpen(false);
                    }}
                  >
                    Apply range
                  </Button>
                  {custom && (
                    <Button size="sm" variant="ghost" onClick={() => { setCustom(null); setOpen(false); }}>
                      Clear
                    </Button>
                  )}
                </div>
              </>
            )}
            {!isCurrentMonth && (
              <Button size="sm" variant="link" className="mt-3" onClick={() => { setMonth(startOfMonth(today)); setOpen(false); }}>
                <CalendarRange /> Back to this month
              </Button>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <Button variant="ghost" size="icon-sm" onClick={() => shiftMonth(1)} aria-label="Next month">
        <ChevronRight />
      </Button>
    </div>
  );
}
