import { formatPaise, type FormatOptions } from '@/lib/finance/money';
import { useProfile } from '@/hooks/queries';
import { cn } from '@/utils/cn';

export function useCurrency() {
  const p = useProfile();
  return p.data?.currency ?? 'INR';
}

/** Formatted money with tabular numerals. `tone="auto"` colours by sign. */
export function Money({
  paise,
  className,
  tone,
  ...opts
}: { paise: number; className?: string; tone?: 'auto' | 'positive' | 'negative' | 'muted' } & FormatOptions) {
  const currency = useCurrency();
  const color =
    tone === 'auto' ? (paise > 0 ? 'text-positive' : paise < 0 ? 'text-danger' : '') : tone === 'positive' ? 'text-positive' : tone === 'negative' ? 'text-danger' : tone === 'muted' ? 'text-fg-muted' : '';
  return <span className={cn('num', color, className)}>{formatPaise(paise, { currency, ...opts })}</span>;
}
