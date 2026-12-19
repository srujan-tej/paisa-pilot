import { useMemo, useState } from 'react';
import { ArrowRightLeft, Copy, MoreHorizontal, Pencil, Trash2, Undo2, CloudUpload, Repeat, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import type { Account, Category, Transaction } from '@/types/domain';
import { PAYMENT_METHOD_LABELS, TRANSACTION_TYPE_LABELS } from '@/types/domain';
import { buildCategoryIndex } from '@/lib/finance/ledger';
import { formatDate } from '@/lib/finance/dates';
import { useQuickAdd } from '@/contexts/QuickAddContext';
import { useDeleteTransaction, useProfile } from '@/hooks/queries';
import { Money } from '@/components/common/Money';
import { CategoryIcon } from '@/components/common/CategoryIcon';
import { Badge, Button } from '@/components/ui/primitives';
import { ConfirmDialog, Dialog, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/overlays';
import { cn } from '@/utils/cn';

export function useTxDisplay(categories: Category[], accounts: Account[]) {
  return useMemo(() => {
    const idx = buildCategoryIndex(categories);
    const acc = new Map(accounts.map((a) => [a.id, a]));
    return {
      idx,
      accountName: (id: string | null) => (id ? acc.get(id)?.name ?? 'Unknown account' : ''),
      category: (id: string | null) => (id ? idx.byId.get(id) : undefined),
    };
  }, [categories, accounts]);
}

export function signedAmount(t: Transaction) {
  switch (t.transaction_type) {
    case 'expense':
      return -t.amount_paise;
    case 'income':
    case 'refund':
      return t.amount_paise;
    case 'adjustment':
      return t.amount_paise;
    default:
      return t.amount_paise; // transfer shown unsigned-neutral
  }
}

export function TransactionRow({ t, categories, accounts, showDate = true, compact }: { t: Transaction; categories: Category[]; accounts: Account[]; showDate?: boolean; compact?: boolean }) {
  const d = useTxDisplay(categories, accounts);
  const { open } = useQuickAdd();
  const del = useDeleteTransaction();
  const profile = useProfile();
  const [confirm, setConfirm] = useState(false);
  const [details, setDetails] = useState(false);
  const cat = d.category(t.category_id);
  const isTransfer = t.transaction_type === 'transfer';
  const title = t.description || t.merchant || (isTransfer ? 'Transfer' : cat?.name) || TRANSACTION_TYPE_LABELS[t.transaction_type];
  const sub = isTransfer
    ? `${d.accountName(t.account_id)} → ${d.accountName(t.transfer_to_account_id)}`
    : [d.idx.pathOf(t.category_id), d.accountName(t.account_id)].filter(Boolean).join(' · ');
  const amount = signedAmount(t);
  const fmt = profile.data?.date_format;

  return (
    <>
      <div className={cn('group flex items-center gap-3 rounded-xl px-2 transition-colors hover:bg-surface-2/70', compact ? 'py-2' : 'py-2.5')}>
        <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setDetails(true)}>
          {isTransfer ? (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-fg-muted">
              <ArrowRightLeft className="size-4" />
            </span>
          ) : t.transaction_type === 'adjustment' ? (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-fg-muted">
              <SlidersHorizontal className="size-4" />
            </span>
          ) : (
            <CategoryIcon icon={cat?.icon} color={cat?.color} />
          )}
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-[14px] font-medium">{title}</span>
              {t.transaction_type === 'refund' && <Badge tone="positive"><Undo2 className="size-3" />Refund</Badge>}
              {t.pending && <Badge tone="warning"><CloudUpload className="size-3" />Pending sync</Badge>}
              {t.recurring_id && <Repeat className="size-3.5 shrink-0 text-fg-subtle" aria-label="Recurring" />}
            </span>
            <span className="block truncate text-[12.5px] text-fg-muted">
              {showDate && <>{formatDate(t.transaction_date, fmt === 'dd MMM yyyy' || !fmt ? 'dd MMM' : fmt)} · </>}
              {sub}
            </span>
          </span>
        </button>
        <Money
          paise={amount}
          signed={!isTransfer}
          decimals="auto"
          className={cn('shrink-0 text-[14px] font-semibold', isTransfer ? 'text-fg-muted' : amount > 0 ? 'text-positive' : 'text-fg')}
        />
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Transaction actions" className="shrink-0 opacity-60 group-hover:opacity-100">
              <MoreHorizontal />
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem icon={<Pencil />} onSelect={() => open({ mode: 'edit', transaction: t })}>
              Edit
            </MenuItem>
            <MenuItem icon={<Copy />} onSelect={() => open({ mode: 'duplicate', transaction: t })}>
              Duplicate
            </MenuItem>
            {t.transaction_type === 'expense' && (
              <MenuItem icon={<Undo2 />} onSelect={() => open({ mode: 'new', defaults: { type: 'refund', category_id: t.category_id ?? undefined, account_id: t.account_id } })}>
                Record refund
              </MenuItem>
            )}
            <MenuSeparator />
            <MenuItem icon={<Trash2 />} danger onSelect={() => setConfirm(true)}>
              Delete
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Delete this transaction?"
        description={
          <>
            <strong className="text-fg">{title}</strong> (<Money paise={Math.abs(t.amount_paise)} />) will be removed and your totals, balances and budgets will update. This cannot be undone.
          </>
        }
        loading={del.isPending}
        onConfirm={async () => {
          await del.mutateAsync(t.id);
          setConfirm(false);
          toast.success('Transaction deleted');
        }}
      />
      <TransactionDetails open={details} onOpenChange={setDetails} t={t} categories={categories} accounts={accounts} />
    </>
  );
}

function TransactionDetails({ open, onOpenChange, t, categories, accounts }: { open: boolean; onOpenChange: (o: boolean) => void; t: Transaction; categories: Category[]; accounts: Account[] }) {
  const d = useTxDisplay(categories, accounts);
  const { open: openForm } = useQuickAdd();
  const rows: [string, React.ReactNode][] = [
    ['Type', TRANSACTION_TYPE_LABELS[t.transaction_type]],
    ['Amount', <Money key="a" paise={Math.abs(t.amount_paise)} decimals="always" className="font-semibold" />],
    ['Date', formatDate(t.transaction_date)],
    t.transaction_type === 'transfer' ? ['From → To', `${d.accountName(t.account_id)} → ${d.accountName(t.transfer_to_account_id)}`] : ['Account', d.accountName(t.account_id)],
    ['Category', t.transaction_type === 'transfer' ? '—' : d.idx.pathOf(t.category_id)],
    ['Merchant', t.merchant || '—'],
    ['Description', t.description || '—'],
    ['Payment method', t.payment_method ? PAYMENT_METHOD_LABELS[t.payment_method] : '—'],
    ['Tags', t.tags.length ? t.tags.join(', ') : '—'],
    ['Notes', t.notes || '—'],
  ];
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Transaction details"
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={() => { onOpenChange(false); openForm({ mode: 'duplicate', transaction: t }); }}>
            <Copy /> Duplicate
          </Button>
          <Button variant="primary" onClick={() => { onOpenChange(false); openForm({ mode: 'edit', transaction: t }); }}>
            <Pencil /> Edit
          </Button>
        </>
      }
    >
      <dl className="divide-y divide-border text-[14px]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 py-2">
            <dt className="text-fg-muted">{k}</dt>
            <dd className="text-right break-words">{v}</dd>
          </div>
        ))}
      </dl>
      {t.pending && <p className="mt-3 rounded-xl bg-warning-soft p-3 text-[12.5px] text-warning">Saved on this device only. It will upload automatically when you're back online.</p>}
    </Dialog>
  );
}
