import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Archive, ArchiveRestore, ArrowRightLeft, CreditCard, MoreHorizontal, Pencil, Plus, Scale, Trash2, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import type { Account, AccountType } from '@/types/domain';
import { ACCOUNT_TYPE_LABELS, isLiability } from '@/types/domain';
import { useAccounts, useBalances, useDeleteAccount, useSaveAccount, useSaveTransaction } from '@/hooks/queries';
import { useRepo } from '@/contexts/DataContext';
import { useQuickAdd } from '@/contexts/QuickAddContext';
import { usePeriod } from '@/contexts/PeriodContext';
import { computeNetWorth, type AccountBalance } from '@/lib/finance/ledger';
import { paiseToInput, parseRupeesToPaise } from '@/lib/finance/money';
import { uuid } from '@/services/queryUtils';
import { Money } from '@/components/common/Money';
import { StatTile } from '@/components/dashboard/StatTile';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, Skeleton, Textarea } from '@/components/ui/primitives';
import { ConfirmDialog, Dialog, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Switch } from '@/components/ui/overlays';
import { cn } from '@/utils/cn';

export default function AccountsPage() {
  const accs = useAccounts();
  const bals = useBalances();
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [adjusting, setAdjusting] = useState<Account | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  useEffect(() => {
    if (params.get('new')) {
      setEditing('new');
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const balances = useMemo(() => new Map<string, AccountBalance>((bals.data ?? []).map((b) => [b.account_id, b])), [bals.data]);
  const accounts = accs.data ?? [];
  const nw = computeNetWorth(accounts, balances);
  const active = accounts.filter((a) => a.is_active);
  const archived = accounts.filter((a) => !a.is_active);

  if (accs.error) return <ErrorState error={accs.error as Error} />;
  if (accs.isLoading || bals.isLoading) return <Skeleton className="h-96" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Accounts</h1>
          <p className="text-[13px] text-fg-muted">Balances include every transaction to date. Credit cards show the amount you owe.</p>
        </div>
        <Button variant="primary" onClick={() => setEditing('new')}>
          <Plus /> New account
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label="Money you have" value={<Money paise={nw.assets_paise} />} sub="Cash, bank, UPI and savings" />
        <StatTile label="Money you owe" value={<Money paise={nw.liabilities_paise} tone={nw.liabilities_paise > 0 ? 'negative' : undefined} />} sub="Credit cards" />
        <StatTile label="Net worth (tracked)" value={<Money paise={nw.net_worth_paise} />} sub="Have − owe, for accounts included in net worth" />
      </div>

      {active.length === 0 ? (
        <Card>
          <EmptyState icon={<Wallet />} title="No accounts yet" description="Start with the places your money lives — Cash, your bank account, a UPI wallet or a credit card." action={<Button variant="primary" onClick={() => setEditing('new')}><Plus /> Add account</Button>} />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {active.map((a) => (
            <AccountCard key={a.id} a={a} b={balances.get(a.id)} onEdit={() => setEditing(a)} onAdjust={() => setAdjusting(a)} />
          ))}
        </div>
      )}

      {archived.length > 0 && (
        <div>
          <button className="text-[13px] font-medium text-fg-muted hover:text-fg" onClick={() => setShowArchived((s) => !s)}>
            {showArchived ? 'Hide' : 'Show'} {archived.length} archived account{archived.length > 1 ? 's' : ''}
          </button>
          {showArchived && (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {archived.map((a) => (
                <AccountCard key={a.id} a={a} b={balances.get(a.id)} onEdit={() => setEditing(a)} onAdjust={() => setAdjusting(a)} />
              ))}
            </div>
          )}
        </div>
      )}

      {editing && <AccountDialog account={editing === 'new' ? null : editing} onClose={() => setEditing(null)} count={accounts.length} />}
      {adjusting && <AdjustDialog account={adjusting} balance={balances.get(adjusting.id)} onClose={() => setAdjusting(null)} />}
    </div>
  );
}

function AccountCard({ a, b, onEdit, onAdjust }: { a: Account; b?: AccountBalance; onEdit: () => void; onAdjust: () => void }) {
  const { open } = useQuickAdd();
  const save = useSaveAccount();
  const del = useDeleteAccount();
  const repo = useRepo();
  const nav = useNavigate();
  const [confirm, setConfirm] = useState<null | 'delete'>(null);
  const liab = isLiability(a.account_type);
  const Icon = liab ? CreditCard : Wallet;
  return (
    <Card className={cn('p-4', !a.is_active && 'opacity-70')}>
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-fg-muted">
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate font-medium">{a.name}</p>
            {!a.is_active && <Badge>Archived</Badge>}
            {!a.include_in_net_worth && <Badge tone="outline">Not in net worth</Badge>}
          </div>
          <p className="text-[12.5px] text-fg-muted">{ACCOUNT_TYPE_LABELS[a.account_type]}{a.description ? ` · ${a.description}` : ''}</p>
        </div>
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Account actions">
              <MoreHorizontal />
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem icon={<Pencil />} onSelect={onEdit}>Edit</MenuItem>
            <MenuItem icon={<Scale />} onSelect={onAdjust}>Adjust balance</MenuItem>
            <MenuItem icon={<ArrowRightLeft />} onSelect={() => nav(`/transactions?account=${a.id}`)}>View transactions</MenuItem>
            <MenuSeparator />
            <MenuItem icon={a.is_active ? <Archive /> : <ArchiveRestore />} onSelect={() => save.mutate({ ...a, is_active: !a.is_active }, { onSuccess: () => toast.success(a.is_active ? 'Account archived' : 'Account restored') })}>
              {a.is_active ? 'Archive' : 'Restore'}
            </MenuItem>
            <MenuItem
              icon={<Trash2 />}
              danger
              onSelect={async () => {
                const u = await repo.accountUsage(a.id);
                if (u.transactions > 0) toast.error(`This account has ${u.transactions} transaction${u.transactions > 1 ? 's' : ''}. Archive it instead to keep your history.`);
                else setConfirm('delete');
              }}
            >
              Delete
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <p className="text-[12px] text-fg-muted">{liab ? 'Amount owed' : 'Current balance'}</p>
          <p className={cn('text-[24px] leading-tight font-semibold tracking-tight', !liab && (b?.balance_paise ?? 0) < 0 && 'text-danger')}>
            <Money paise={b?.balance_paise ?? 0} />
          </p>
          <p className="text-[11.5px] text-fg-subtle">Opening <Money paise={a.opening_balance_paise} /></p>
        </div>
        {a.is_active && (
          <div className="flex gap-1.5">
            {liab ? (
              <Button size="sm" onClick={() => open({ defaults: { type: 'transfer' } })}>
                Pay card
              </Button>
            ) : (
              <Button size="sm" onClick={() => open({ defaults: { type: 'transfer', account_id: a.id } })}>
                <ArrowRightLeft /> Transfer
              </Button>
            )}
            <Button size="sm" variant="primary" onClick={() => open({ defaults: { account_id: a.id } })}>
              <Plus />
            </Button>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirm === 'delete'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Delete ${a.name}?`}
        description="This account has no transactions, so it can be deleted safely. Any recurring schedules using it are removed too."
        loading={del.isPending}
        onConfirm={async () => {
          await del.mutateAsync(a.id);
          setConfirm(null);
          toast.success('Account deleted');
        }}
      />
    </Card>
  );
}

function AccountDialog({ account, onClose, count }: { account: Account | null; onClose: () => void; count: number }) {
  const save = useSaveAccount();
  const [v, setV] = useState({
    name: account?.name ?? '',
    account_type: account?.account_type ?? ('bank' as AccountType),
    opening: account ? paiseToInput(account.opening_balance_paise) : '0',
    currency: account?.currency ?? 'INR',
    description: account?.description ?? '',
    include_in_net_worth: account?.include_in_net_worth ?? true,
    is_active: account?.is_active ?? true,
  });
  const [err, setErr] = useState<string | null>(null);
  const liab = isLiability(v.account_type);
  const submit = async () => {
    const opening = parseRupeesToPaise(v.opening || '0');
    if (!v.name.trim()) return setErr('Give the account a name');
    if (opening === null) return setErr('Opening balance must be a number');
    await save.mutateAsync({
      id: account?.id, name: v.name.trim(), account_type: v.account_type, opening_balance_paise: opening, currency: v.currency, description: v.description.trim() || null,
      include_in_net_worth: v.include_in_net_worth, is_active: v.is_active, sort_order: account?.sort_order ?? count,
    });
    toast.success(account ? 'Account updated' : 'Account created');
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={account ? 'Edit account' : 'New account'}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} loading={save.isPending}>Save</Button>
        </>
      }
    >
      <div className="space-y-3">
        {err && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger">{err}</p>}
        <Field label="Name">
          <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="HDFC Savings, Cash, GPay…" autoFocus />
        </Field>
        <Field label="Type">
          <Select value={v.account_type} onChange={(e) => setV({ ...v, account_type: e.target.value as AccountType })}>
            {Object.entries(ACCOUNT_TYPE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        <Field label={liab ? 'Amount owed when you start tracking (₹)' : 'Opening balance (₹)'} hint={liab ? 'Credit cards are liabilities: purchases raise what you owe, bill payments (transfers) lower it.' : 'What the account held on the day you start tracking.'}>
          <Input inputMode="decimal" value={v.opening} onChange={(e) => setV({ ...v, opening: e.target.value })} />
        </Field>
        <Field label="Currency" hint="Multi-currency support is planned; amounts are treated as INR today.">
          <Select value={v.currency} onChange={(e) => setV({ ...v, currency: e.target.value })} disabled>
            <option value="INR">INR — Indian Rupee</option>
          </Select>
        </Field>
        <Field label="Description (optional)">
          <Textarea rows={2} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
        </Field>
        <label className="flex items-center justify-between rounded-xl bg-surface-2/60 px-3 py-2.5 text-[14px]">
          Include in net worth
          <Switch checked={v.include_in_net_worth} onCheckedChange={(x) => setV({ ...v, include_in_net_worth: x })} label="Include in net worth" />
        </label>
        {account && (
          <label className="flex items-center justify-between rounded-xl bg-surface-2/60 px-3 py-2.5 text-[14px]">
            Active
            <Switch checked={v.is_active} onCheckedChange={(x) => setV({ ...v, is_active: x })} label="Active" />
          </label>
        )}
      </div>
    </Dialog>
  );
}

/** Records a transparent `adjustment` transaction for the difference — never edits history silently. */
function AdjustDialog({ account, balance, onClose }: { account: Account; balance?: AccountBalance; onClose: () => void }) {
  const save = useSaveTransaction();
  const { today } = usePeriod();
  const current = balance?.balance_paise ?? 0;
  const [actual, setActual] = useState(paiseToInput(current));
  const [note, setNote] = useState('');
  const liab = isLiability(account.account_type);
  const p = parseRupeesToPaise(actual);
  // Adjustment amounts are net-value deltas: for liabilities more owed = negative
  const delta = p === null ? null : liab ? current - p : p - current;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Adjust ${account.name}`}
      description="Record the real balance. The difference is saved as a visible adjustment — it is not counted as income or spending."
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!delta}
            loading={save.isPending}
            onClick={async () => {
              await save.mutateAsync({
                draft: {
                  id: uuid(), account_id: account.id, category_id: null, transaction_type: 'adjustment', amount_paise: delta!, transaction_date: today,
                  merchant: null, description: 'Balance adjustment', notes: note || null, payment_method: null, tags: [], transfer_from_account_id: null,
                  transfer_to_account_id: null, transfer_group_id: null, recurring_id: null, recurring_occurrence: null, refund_of_id: null,
                },
              });
              toast.success('Balance adjusted');
              onClose();
            }}
          >
            Record adjustment
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-[13px] text-fg-muted">Sailors Mtracker shows <Money paise={current} className="font-medium text-fg" /> {liab ? 'owed' : ''}.</p>
        <Field label={liab ? 'Actual amount owed (₹)' : 'Actual balance (₹)'}>
          <Input inputMode="decimal" value={actual} onChange={(e) => setActual(e.target.value)} autoFocus />
        </Field>
        {delta !== null && delta !== 0 && (
          <p className="text-[13px]">
            Adjustment: <Money paise={liab ? -delta : delta} signed tone="auto" className="font-semibold" />
          </p>
        )}
        <Field label="Note (optional)">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. cash count, forgot small expenses" />
        </Field>
      </div>
    </Dialog>
  );
}
