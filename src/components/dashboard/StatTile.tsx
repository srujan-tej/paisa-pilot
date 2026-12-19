import type { ReactNode } from 'react';
import { Card } from '@/components/ui/primitives';
import { cn } from '@/utils/cn';

export function StatTile({ label, value, sub, icon, className, info }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; className?: string; info?: string }) {
  return (
    <Card className={cn('p-4', className)}>
      <div className="flex items-center gap-2 text-[12.5px] font-medium text-fg-muted" title={info}>
        {icon && <span className="text-fg-subtle [&_svg]:size-4">{icon}</span>}
        {label}
      </div>
      <div className="mt-1.5 text-[22px] leading-tight font-semibold tracking-tight">{value}</div>
      {sub && <div className="mt-1 text-[12.5px] text-fg-muted">{sub}</div>}
    </Card>
  );
}
