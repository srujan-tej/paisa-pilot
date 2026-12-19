import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import type { BudgetStatus } from '@/lib/finance/budgets';
import { Money } from '@/components/common/Money';
import { CategoryIcon } from '@/components/common/CategoryIcon';
import { Badge, Progress } from '@/components/ui/primitives';
import { stateLabel, stateTone } from '@/components/charts/Charts';
import { cn } from '@/utils/cn';

export function BudgetStateBadge({ s }: { s: BudgetStatus }) {
  const tone = stateTone(s.state);
  const Icon = tone === 'danger' ? CircleAlert : tone === 'warning' ? TriangleAlert : CircleCheck;
  return (
    <Badge tone={tone}>
      <Icon className="size-3" />
      {stateLabel[s.state]}
    </Badge>
  );
}

/** Category | Budget | Spent | Remaining | % used, with a progress bar capped visually at 100%. */
export function BudgetRow({ s, onClick, compact }: { s: BudgetStatus; onClick?: () => void; compact?: boolean }) {
  const tone = stateTone(s.state);
  return (
    <button onClick={onClick} className={cn('block w-full rounded-xl px-2 text-left transition-colors hover:bg-surface-2/70', compact ? 'py-2' : 'py-3', s.budget.is_paused && 'opacity-60')}>
      <div className="flex items-center gap-3">
        <CategoryIcon icon={s.category?.icon} color={s.category?.color} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-[14px] font-medium">{s.category?.name ?? 'Unknown'}</span>
              {s.budget.is_paused ? <Badge>Paused</Badge> : s.state !== 'comfortable' && <BudgetStateBadge s={s} />}
            </span>
            <span className={cn('num shrink-0 text-[13px] font-semibold', s.state === 'over' ? 'text-danger' : tone === 'warning' ? 'text-warning' : 'text-fg-muted')}>{s.utilisation}%</span>
          </div>
          <Progress value={s.bar_percent} tone={tone} className="mt-1.5" label={`${s.category?.name} budget used`} />
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 text-[12px] text-fg-muted">
            <span>
              <Money paise={s.spent_paise} className="font-medium text-fg" /> of <Money paise={s.effective_limit_paise} />
              {s.rollover_paise > 0 && <span className="text-fg-subtle"> (incl. <Money paise={s.rollover_paise} /> rollover)</span>}
            </span>
            {s.overspent_paise > 0 ? (
              <span className="font-medium text-danger">
                <Money paise={s.overspent_paise} /> over
              </span>
            ) : (
              <span>
                <Money paise={s.remaining_paise} className="font-medium text-fg" /> left
              </span>
            )}
          </div>
        </div>
      </div>
    </button>
  );
}
