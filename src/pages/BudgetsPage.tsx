import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { CalendarClock, Copy, Pause, Pencil, Play, Plus, Repeat, Target, Trash2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import type { Budget, RecurringFrequency, RecurringTransaction } from '@/types/domain';
import { usePeriod } from '@/contexts/PeriodContext';
import { useFinanceData, useBudgetStatuses } from '@/hooks/useFinance';
import { useDeleteBudget, useDeleteRecurring, useRecurring, useSaveBudget, useSaveBudgets, useSaveRecurring, usePostRecurring } from '@/hooks/queries';
import { addMonths, formatDate, formatMonth, monthRange, startOfMonth } from '@/lib/finance/dates';
import { budgetsForMonth, nestedUnder, summariseBudgets, withoutNestedBudgets, type BudgetStatus } from '@/lib/finance/budgets';
import { buildCategoryIndex } from '@/lib/finance/ledger';
import { paiseToInput, parseRupeesToPaise } from '@/lib/finance/money';
import { detectRecurring } from '@/lib/finance/analytics';
import { FREQUENCY_LABELS, dueOccurrences } from '@/lib/finance/recurring';
import { BudgetRow } from '@/components/budgets/BudgetRow';
import { Money } from '@/components/common/Money';
import { AccountSelect, CategorySelect } from '@/components/common/Pickers';
import { StatTile } from '@/components/dashboard/StatTile';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, Input, Segmented, Select, Skeleton } from '@/components/ui/primitives';
import { ConfirmDialog, Dialog, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Switch } from '@/components/ui/overlays';

export default function BudgetsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'recurring' ? 'recurring' : 'budgets';
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-semibold tracking-tight">{tab === 'budgets' ? 'Budgets' : 'Recurring'}</h1>
        <Segmented
          value={tab}
          onChange={(t) => setParams(t === 'budgets' ? {} : { tab: t }, { replace: true })}
          options={[
            { value: 'budgets', label: <span className="flex items-center gap-1.5"><Target className="size-3.5" />Monthly budgets</span> },
            { value: 'recurring', label: <span className="flex items-center gap-1.5"><Repeat className="size-3.5" />Recurring</span> },
          ]}
        />
      </div>
      {tab === 'budgets' ? <BudgetsTab /> : <RecurringTab />}
    </div>
  );
}

function BudgetsTab() {
  const data = useFinanceData();
  const { month } = usePeriod();
  const statuses = useBudgetStatuses(month, data);
  const nav = useNavigate();
  const copy = useSaveBudgets();
  const [editing, setEditing] = useState<Budget | 'new' | null>(null);
  const idx = useMemo(() => buildCategoryIndex(data.categories), [data.categories]);
  const top = useMemo(() => withoutNestedBudgets(statuses, data.categories), [statuses, data.categories]);
  const summary = summariseBudgets(top);
  const prevMonth = addMonths(month, -1);
  const prevBudgets = budgetsForMonth(data.budgets, prevMonth);
  const missingFromPrev = prevBudgets.filter((p) => !statuses.some((s) => s.budget.category_id === p.category_id));

  if (data.error) return <ErrorState error={data.error} />;
  if (data.loading) return <Skeleton className="h-96" />;

  const copyPrevious = async () => {
    const r = monthRange(month);
    const n = await copy.mutateAsync(missingFromPrev.map((b) => ({ category_id: b.category_id, period_start: r.from, period_end: r.to, limit_paise: b.limit_paise, rollover_enabled: b.rollover_enabled, is_paused: false })));
    toast.success(`Copied ${n} budget${n === 1 ? '' : 's'} from ${formatMonth(prevMonth)}`);
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Total budgeted" value={<Money paise={summary.total_limit_paise} />} sub={formatMonth(month)} />
        <StatTile label="Spent" value={<Money paise={summary.total_spent_paise} />} sub={`${summary.total_limit_paise ? Math.round((summary.total_spent_paise / summary.total_limit_paise) * 1000) / 10 : 0}% of budget`} />
        <StatTile label="Unused" value={<Money paise={summary.total_unused_paise} />} sub={`${summary.within + summary.approaching} within limit`} />
        <StatTile label="Overspent" value={<Money paise={summary.total_overspent_paise} tone={summary.total_overspent_paise ? 'negative' : undefined} />} sub={`${summary.exceeded} over budget`} />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => setEditing('new')}>
          <Plus /> New budget
        </Button>
        {missingFromPrev.length > 0 && (
          <Button onClick={copyPrevious} loading={copy.isPending}>
            <Copy /> Copy {missingFromPrev.length} from {formatMonth(prevMonth, false)}
          </Button>
        )}
      </div>

      <Card>
        <CardHeader title={`${formatMonth(month)} budgets`} description="Tap a budget to see its transactions. Bars stop at 100% — numbers never do." />
        <CardBody className="px-3">
          {statuses.length === 0 ? (
            <EmptyState
              icon={<Target />}
              title="No budgets for this month"
              description="Pick a category and set a monthly limit. You'll get alerts at 70%, 85% and when you go over."
              action={
                <Button variant="primary" onClick={() => setEditing('new')}>
                  <Plus /> Create a budget
                </Button>
              }
            />
          ) : (
            statuses.map((s) => {
              const parent = nestedUnder(s, statuses, idx);
              return (
                <div key={s.budget.id} className="flex items-start gap-1">
                  <div className="min-w-0 flex-1">
                    <BudgetRow s={s} onClick={() => nav(`/transactions?category=${s.budget.category_id}&from=${s.budget.period_start}&to=${s.budget.period_end}`)} />
                    {parent && <p className="-mt-1 pb-2 pl-12 text-[11.5px] text-fg-subtle">Also counted inside your {parent.category?.name} budget (not double-counted in totals).</p>}
                  </div>
                  <BudgetActions s={s} onEdit={() => setEditing(s.budget)} />
                </div>
              );
            })
          )}
        </CardBody>
      </Card>

      {editing && <BudgetDialog budget={editing === 'new' ? null : editing} month={month} onClose={() => setEditing(null)} existing={data.budgets} />}
    </>
  );
}

function BudgetActions({ s, onEdit }: { s: BudgetStatus; onEdit: () => void }) {
  const save = useSaveBudget();
  const del = useDeleteBudget();
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="mt-3" aria-label="Budget actions">
            <Pencil />
          </Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem icon={<Pencil />} onSelect={onEdit}>
            Edit limit
          </MenuItem>
          <MenuItem icon={s.budget.is_paused ? <Play /> : <Pause />} onSelect={() => save.mutate({ ...s.budget, is_paused: !s.budget.is_paused })}>
            {s.budget.is_paused ? 'Resume' : 'Pause'}
          </MenuItem>
          <MenuSeparator />
          <MenuItem icon={<Trash2 />} danger onSelect={() => setConfirm(true)}>
            Delete
          </MenuItem>
        </MenuContent>
      </Menu>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Delete this budget?"
        description={`The ${s.category?.name} budget for this period and its alert history will be removed. Your transactions are not affected.`}
        loading={del.isPending}
        onConfirm={async () => {
          await del.mutateAsync(s.budget.id);
          setConfirm(false);
          toast.success('Budget deleted');
        }}
      />
    </>
  );
}

function BudgetDialog({ budget, month, onClose, existing }: { budget: Budget | null; month: string; onClose: () => void; existing: Budget[] }) {
  const data = useFinanceData();
  const save = useSaveBudget();
  const saveMany = useSaveBudgets();
  const [categoryId, setCategoryId] = useState<string | null>(budget?.category_id ?? null);
  const [limit, setLimit] = useState(budget ? paiseToInput(budget.limit_paise) : '');
  const [start, setStart] = useState(budget?.period_start.slice(0, 7) ?? month.slice(0, 7));
  const [months, setMonths] = useState(1);
  const [rollover, setRollover] = useState(budget?.rollover_enabled ?? false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    const p = parseRupeesToPaise(limit);
    if (!categoryId) return setErr('Choose a category');
    if (p === null || p <= 0) return setErr('Enter a limit greater than zero');
    setErr(null);
    if (budget) {
      await save.mutateAsync({ ...budget, limit_paise: p, rollover_enabled: rollover });
      toast.success('Budget updated');
    } else {
      const drafts = Array.from({ length: months }, (_, i) => {
        const r = monthRange(addMonths(startOfMonth(`${start}-01`), i));
        return { category_id: categoryId, period_start: r.from, period_end: r.to, limit_paise: p, rollover_enabled: rollover, is_paused: false };
      });
      const clashes = drafts.filter((d) => existing.some((b) => b.category_id === d.category_id && b.period_start === d.period_start));
      if (clashes.length === drafts.length) return setErr('A budget for this category already exists for that month — edit it instead.');
      const n = months === 1 ? (await save.mutateAsync(drafts[0]), 1) : await saveMany.mutateAsync(drafts);
      toast.success(`Created ${n} budget${n === 1 ? '' : 's'}${clashes.length ? ` (skipped ${clashes.length} existing)` : ''}`);
    }
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={budget ? 'Edit budget' : 'New budget'}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} loading={save.isPending || saveMany.isPending}>
            {budget ? 'Save' : 'Create'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Category" hint="A budget on a parent category (e.g. Food and Dining) covers all its subcategories.">
          <CategorySelect categories={data.categories} type="expense" value={categoryId} onChange={setCategoryId} className={budget ? 'pointer-events-none opacity-70' : ''} />
        </Field>
        <Field label="Monthly limit (₹)" error={err ?? undefined}>
          <Input inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="2000" autoFocus />
        </Field>
        {!budget && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Starting month">
              <Input type="month" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Repeat for">
              <Select value={months} onChange={(e) => setMonths(Number(e.target.value))}>
                {[1, 2, 3, 6, 12].map((n) => (
                  <option key={n} value={n}>
                    {n} month{n > 1 ? 's' : ''}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        {budget && <p className="text-[12.5px] text-fg-muted">Period: {formatDate(budget.period_start)} – {formatDate(budget.period_end)}</p>}
        <label className="flex items-center justify-between gap-3 rounded-xl bg-surface-2/60 px-3 py-2.5">
          <span>
            <span className="block text-[14px] font-medium">Roll over unused money</span>
            <span className="block text-[12px] text-fg-muted">Unspent funds carry into next month's budget (off by default).</span>
          </span>
          <Switch checked={rollover} onCheckedChange={setRollover} label="Roll over unused money" />
        </label>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Recurring
// ---------------------------------------------------------------------------

function RecurringTab() {
  const data = useFinanceData();
  const rec = useRecurring();
  const post = usePostRecurring();
  const del = useDeleteRecurring();
  const [editing, setEditing] = useState<Partial<RecurringTransaction> | null>(null);
  const [confirm, setConfirm] = useState<RecurringTransaction | null>(null);
  const idx = useMemo(() => buildCategoryIndex(data.categories), [data.categories]);
  const candidates = useMemo(() => {
    const scheduledLabels = new Set((rec.data ?? []).map((r) => r.description.toLowerCase()));
    return detectRecurring(data.transactions, data.today).filter((c) => !scheduledLabels.has(c.label.toLowerCase()));
  }, [data.transactions, data.today, rec.data]);

  if (rec.isLoading || data.loading) return <Skeleton className="h-96" />;
  const list = rec.data ?? [];

  return (
    <>
      <div className="flex gap-2">
        <Button variant="primary" onClick={() => setEditing({})}>
          <Plus /> New schedule
        </Button>
      </div>
      <Card>
        <CardHeader title="Schedules" description="Reminders by default. Turn on auto-record only for fixed payments — each occurrence is still recorded once, even across devices." />
        <CardBody className="px-3">
          {list.length === 0 ? (
            <EmptyState icon={<CalendarClock />} title="No recurring schedules" description="Add rent, subscriptions, EMIs or salary to get reminders when they're due." />
          ) : (
            list.map((r) => {
              const due = dueOccurrences(r, data.today, 12);
              return (
                <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-3 hover:bg-surface-2/60">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-[14px] font-medium">
                      {r.description}
                      {!r.is_active && <Badge>Inactive</Badge>}
                      {r.auto_create && <Badge tone="info">Auto-record</Badge>}
                      {due.length > 0 && <Badge tone="warning">{due.length} due</Badge>}
                    </p>
                    <p className="text-[12.5px] text-fg-muted">
                      <Money paise={r.amount_paise} /> · {r.interval_count > 1 ? `Every ${r.interval_count} ${r.frequency.replace('ly', '').replace('dai', 'day')}s` : FREQUENCY_LABELS[r.frequency]} · {idx.pathOf(r.category_id)} · next {formatDate(r.next_due_date)}
                    </p>
                  </div>
                  {due.length > 0 && (
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => post.mutate({ id: r.id, due: due[0], skip: true })}>
                        Skip {formatDate(due[0], 'dd MMM')}
                      </Button>
                      <Button size="sm" variant="primary" onClick={() => post.mutate({ id: r.id, due: due[0] }, { onSuccess: (x) => toast.success(x ? 'Recorded' : 'Already recorded') })}>
                        Record {formatDate(due[0], 'dd MMM')}
                      </Button>
                    </div>
                  )}
                  <Menu>
                    <MenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label="Schedule actions">
                        <Pencil />
                      </Button>
                    </MenuTrigger>
                    <MenuContent>
                      <MenuItem icon={<Pencil />} onSelect={() => setEditing(r)}>
                        Edit
                      </MenuItem>
                      <MenuItem icon={<Trash2 />} danger onSelect={() => setConfirm(r)}>
                        Delete
                      </MenuItem>
                    </MenuContent>
                  </Menu>
                </div>
              );
            })
          )}
        </CardBody>
      </Card>

      {candidates.length > 0 && (
        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><Sparkles className="size-4 text-info" />Looks recurring</span>} description="Detected from your history: same payee, similar amount, regular gaps." />
          <CardBody className="space-y-2">
            {candidates.slice(0, 8).map((c) => (
              <div key={c.key} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-2/60 px-3 py-2">
                <div>
                  <p className="text-[14px] font-medium">{c.label}</p>
                  <p className="text-[12.5px] text-fg-muted">
                    ~<Money paise={c.typical_amount_paise} /> {c.cadence} · seen {c.occurrences}× · last {formatDate(c.last_date, 'dd MMM')} · {idx.pathOf(c.category_id)}
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() =>
                    setEditing({
                      description: c.label, amount_paise: c.typical_amount_paise, category_id: c.category_id, account_id: c.account_id, transaction_type: c.transaction_type,
                      frequency: c.cadence, next_due_date: c.next_expected,
                    })
                  }
                >
                  <Repeat /> Make a schedule
                </Button>
              </div>
            ))}
          </CardBody>
        </Card>
      )}

      {editing && <RecurringDialog initial={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Delete this schedule?"
        description="Future reminders stop. Transactions already recorded stay in your history."
        loading={del.isPending}
        onConfirm={async () => {
          await del.mutateAsync(confirm!.id);
          setConfirm(null);
          toast.success('Schedule deleted');
        }}
      />
    </>
  );
}

function RecurringDialog({ initial, onClose }: { initial: Partial<RecurringTransaction>; onClose: () => void }) {
  const data = useFinanceData();
  const save = useSaveRecurring();
  const [v, setV] = useState({
    description: initial.description ?? '',
    amount: initial.amount_paise ? paiseToInput(initial.amount_paise) : '',
    transaction_type: initial.transaction_type ?? 'expense',
    category_id: initial.category_id ?? null,
    account_id: initial.account_id ?? data.accounts.find((a) => a.is_active)?.id ?? null,
    frequency: initial.frequency ?? ('monthly' as RecurringFrequency),
    interval_count: initial.interval_count ?? 1,
    next_due_date: initial.next_due_date ?? data.today,
    end_date: initial.end_date ?? '',
    auto_create: initial.auto_create ?? false,
    remind: initial.remind ?? true,
    is_active: initial.is_active ?? true,
  });
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((s) => ({ ...s, [k]: val }));

  const submit = async () => {
    const amount = parseRupeesToPaise(v.amount);
    if (!v.description.trim()) return setErr('Add a name');
    if (amount === null || amount <= 0) return setErr('Enter an amount');
    if (!v.account_id) return setErr('Choose an account');
    if (!v.category_id) return setErr('Choose a category');
    await save.mutateAsync({
      id: initial.id,
      description: v.description.trim(), merchant: initial.merchant ?? null, amount_paise: amount, transaction_type: v.transaction_type, category_id: v.category_id,
      account_id: v.account_id, frequency: v.frequency, interval_count: v.interval_count, next_due_date: v.next_due_date, end_date: v.end_date || null,
      auto_create: v.auto_create, remind: v.remind, is_active: v.is_active,
    });
    toast.success(initial.id ? 'Schedule updated' : 'Schedule created');
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={initial.id ? 'Edit schedule' : 'New recurring schedule'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {err && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger">{err}</p>}
        <Segmented
          className="w-full"
          value={v.transaction_type}
          onChange={(t) => {
            set('transaction_type', t);
            set('category_id', null);
          }}
          options={[
            { value: 'expense', label: 'Expense' },
            { value: 'income', label: 'Income' },
          ]}
        />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name">
            <Input value={v.description} onChange={(e) => set('description', e.target.value)} placeholder="Rent, Netflix…" />
          </Field>
          <Field label="Amount (₹)">
            <Input inputMode="decimal" value={v.amount} onChange={(e) => set('amount', e.target.value)} />
          </Field>
          <Field label="Category">
            <CategorySelect categories={data.categories} type={v.transaction_type} value={v.category_id} onChange={(x) => set('category_id', x)} />
          </Field>
          <Field label="Account">
            <AccountSelect accounts={data.accounts} value={v.account_id} onChange={(x) => set('account_id', x)} />
          </Field>
          <Field label="Repeats">
            <Select value={v.frequency} onChange={(e) => set('frequency', e.target.value as RecurringFrequency)}>
              {Object.entries(FREQUENCY_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Every">
            <Input type="number" min={1} max={365} value={v.interval_count} onChange={(e) => set('interval_count', Math.max(1, Number(e.target.value) || 1))} />
          </Field>
          <Field label="Next due">
            <Input type="date" value={v.next_due_date} onChange={(e) => set('next_due_date', e.target.value)} />
          </Field>
          <Field label="Ends (optional)">
            <Input type="date" value={v.end_date} onChange={(e) => set('end_date', e.target.value)} />
          </Field>
        </div>
        <label className="flex items-center justify-between gap-3 rounded-xl bg-surface-2/60 px-3 py-2.5">
          <span>
            <span className="block text-[14px] font-medium">Remind me when due</span>
          </span>
          <Switch checked={v.remind} onCheckedChange={(x) => set('remind', x)} label="Remind me" />
        </label>
        <label className="flex items-center justify-between gap-3 rounded-xl bg-surface-2/60 px-3 py-2.5">
          <span>
            <span className="block text-[14px] font-medium">Auto-record when due</span>
            <span className="block text-[12px] text-fg-muted">Records the transaction automatically the next time you open the app on or after the due date.</span>
          </span>
          <Switch checked={v.auto_create} onCheckedChange={(x) => set('auto_create', x)} label="Auto-record" />
        </label>
        {initial.id && (
          <label className="flex items-center justify-between gap-3 rounded-xl bg-surface-2/60 px-3 py-2.5">
            <span className="text-[14px] font-medium">Active</span>
            <Switch checked={v.is_active} onCheckedChange={(x) => set('is_active', x)} label="Active" />
          </label>
        )}
      </div>
    </Dialog>
  );
}
