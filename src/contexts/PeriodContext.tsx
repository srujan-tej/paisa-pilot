/** The period shown across Overview / Insights / Reports. Defaults to the current IST month. */
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { DateRange, ISODate } from '@/types/domain';
import { addMonths, monthRange, startOfMonth, todayInTz } from '@/lib/finance/dates';
import { useProfileTz } from '@/hooks/useProfileTz';

interface PeriodCtx {
  today: ISODate;
  /** First day of the selected month */
  month: ISODate;
  /** Custom range (overrides month for charts and lists when set) */
  custom: DateRange | null;
  range: DateRange;
  isCurrentMonth: boolean;
  setMonth: (d: ISODate) => void;
  shiftMonth: (n: number) => void;
  setCustom: (r: DateRange | null) => void;
}

const Ctx = createContext<PeriodCtx | null>(null);

export function PeriodProvider({ children }: { children: ReactNode }) {
  const tz = useProfileTz();
  const today = todayInTz(tz);
  const [month, setMonthState] = useState<ISODate>(() => startOfMonth(today));
  const [custom, setCustom] = useState<DateRange | null>(null);

  const value = useMemo<PeriodCtx>(() => {
    const range = custom ?? monthRange(month);
    return {
      today,
      month,
      custom,
      range,
      isCurrentMonth: !custom && startOfMonth(today) === month,
      setMonth: (d) => {
        setCustom(null);
        setMonthState(startOfMonth(d));
      },
      shiftMonth: (n) => {
        setCustom(null);
        setMonthState((m) => addMonths(m, n));
      },
      setCustom: (r) => {
        setCustom(r);
        if (r) setMonthState(startOfMonth(r.from));
      },
    };
  }, [today, month, custom]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePeriod() {
  const c = useContext(Ctx);
  if (!c) throw new Error('usePeriod outside PeriodProvider');
  return c;
}
