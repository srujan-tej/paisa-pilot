import { useEffect, useMemo, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowRightLeft, ChevronDown, ChevronUp } from 'lucide-react';
import { toast } from 'sonner';
import type { Account, Category, PaymentMethod, Transaction, TransactionDraft } from '@/types/domain';
import { PAYMENT_METHOD_LABELS } from '@/types/domain';
import { paiseToInput, parseRupeesToPaise } from '@/lib/finance/money';
import { isValidISODate } from '@/lib/finance/dates';
import { useAccounts, useCategories, useProfile, useSaveTransaction, useSeedCategories } from '@/hooks/queries';
import { usePeriod } from '@/contexts/PeriodContext';
import { uuid } from '@/services/queryUtils';
import { Button, Field, Input, Segmented, Select, Textarea } from '@/components/ui/primitives';
import { AccountSelect, CategorySelect } from '@/components/common/Pickers';
import { CategoryIcon } from '@/components/common/CategoryIcon';
import { cn } from '@/utils/cn';
import { getRecent, pushRecent } from '@/utils/recent';
import { currencySymbol } from '@/lib/finance/money';

type FormType = 'expense' | 'income' | 'transfer' | 'refund';

const schema = z
  .object({
    type: z.enum(['expense', 'income', 'transfer', 'refund']),
    amount: z.string().trim().min(1, 'Enter an amount'),
    category_id: z.string().nullable(),
    account_id: z.string().min(1, 'Choose an account'),
    to_account_id: z.string().nullable(),
    date: z.string().refine(isValidISODate, 'Enter a valid date'),
    merchant: z.string().max(120),
    description: z.string().max(300),
    notes: z.string().max(2000),
    payment_method: z.string(),
    tags: z.string().max(400),
  })
  .superRefine((v, ctx) => {
    const p = parseRupeesToPaise(v.amount);
    if (p === null) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Use a number like 150 or 80.50' });
    else if (p <= 0) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Amount must be more than zero' });
    else if (p > 1_00_00_00_000_00) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'That amount looks too large' });
    if (v.type === 'transfer') {
      if (!v.to_account_id) ctx.addIssue({ code: 'custom', path: ['to_account_id'], message: 'Choose where the money goes' });
      else if (v.to_account_id === v.account_id) ctx.addIssue({ code: 'custom', path: ['to_account_id'], message: 'Choose a different account' });
    } else if (!v.category_id) {
      ctx.addIssue({ code: 'custom', path: ['category_id'], message: 'Choose a category' });
    }
  });

type FormValues = z.infer<typeof schema>;

export interface TransactionFormProps {
  initial?: Transaction | null;
  mode: 'new' | 'edit' | 'duplicate';
  defaults?: Partial<{ type: FormType; category_id: string; account_id: string; date: string }>;
  onDone: () => void;
}

export function TransactionForm({ initial, mode, defaults, onDone }: TransactionFormProps) {
  const { today } = usePeriod();
  const cats = useCategories();
  const accs = useAccounts();
  const profile = useProfile();
  const save = useSaveTransaction();
  const [more, setMore] = useState(Boolean(initial && (initial.notes || initial.tags.length || initial.payment_method)));
  const amountRef = useRef<HTMLInputElement | null>(null);
  const categories = useMemo(() => cats.data ?? [], [cats.data]);
  const accounts = useMemo(() => accs.data ?? [], [accs.data]);
  const activeAccounts = accounts.filter((a) => a.is_active);

  const defaultAccount =
    initial?.account_id ??
    defaults?.account_id ??
    getRecent('accounts').find((id) => activeAccounts.some((a) => a.id === id)) ??
    profile.data?.default_account_id ??
    activeAccounts[0]?.id ??
    '';

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      type: (initial?.transaction_type as FormType) ?? defaults?.type ?? 'expense',
      amount: initial ? paiseToInput(Math.abs(initial.amount_paise)) : '',
      category_id: initial?.category_id ?? defaults?.category_id ?? null,
      account_id: defaultAccount,
      to_account_id: initial?.transfer_to_account_id ?? null,
      date: mode === 'duplicate' ? today : initial?.transaction_date ?? defaults?.date ?? today,
      merchant: initial?.merchant ?? '',
      description: initial?.description ?? '',
      notes: initial?.notes ?? '',
      payment_method: initial?.payment_method ?? '',
      tags: initial?.tags.join(', ') ?? '',
    },
  });
  const { register, handleSubmit, control, watch, setValue, formState, reset } = form;
  const type = watch('type');
  const categoryId = watch('category_id');

  // Account list may load after the form mounts
  useEffect(() => {
    if (!form.getValues('account_id') && defaultAccount) setValue('account_id', defaultAccount);
  }, [defaultAccount, form, setValue]);

  useEffect(() => {
    const t = setTimeout(() => amountRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, []);

  const catType = type === 'income' ? 'income' : 'expense';
  const recentCats = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c]));
    return getRecent(`categories-${catType}`)
      .map((id) => byId.get(id))
      .filter((c): c is Category => !!c && !c.is_archived)
      .slice(0, 6);
  }, [categories, catType]);
  const recentAccounts = useMemo(() => {
    const order = getRecent('accounts');
    return [...activeAccounts].sort((a, b) => {
      const ia = order.indexOf(a.id);
      const ib = order.indexOf(b.id);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.sort_order - b.sort_order;
    }).slice(0, 4);
  }, [activeAccounts]);

  const submit = (andAnother: boolean) =>
    handleSubmit(async (v) => {
      const amount = parseRupeesToPaise(v.amount)!;
      const draft: TransactionDraft = {
        id: mode === 'edit' && initial ? initial.id : uuid(),
        account_id: v.account_id,
        category_id: v.type === 'transfer' ? null : v.category_id,
        transaction_type: v.type,
        amount_paise: amount,
        transaction_date: v.date,
        merchant: v.merchant.trim() || null,
        description: v.description.trim() || null,
        notes: v.notes.trim() || null,
        payment_method: (v.payment_method || null) as PaymentMethod | null,
        tags: v.tags.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 20),
        transfer_from_account_id: v.type === 'transfer' ? v.account_id : null,
        transfer_to_account_id: v.type === 'transfer' ? v.to_account_id : null,
        transfer_group_id: null,
        recurring_id: mode === 'edit' ? initial?.recurring_id ?? null : null,
        recurring_occurrence: mode === 'edit' ? initial?.recurring_occurrence ?? null : null,
        refund_of_id: mode === 'edit' ? initial?.refund_of_id ?? null : null,
      };
      const saved = await save.mutateAsync({ draft, expectedVersion: mode === 'edit' && initial ? initial.version : undefined });
      if (v.category_id && v.type !== 'transfer') pushRecent(`categories-${catType}`, v.category_id);
      pushRecent('accounts', v.account_id);
      toast.success(saved.pending ? 'Saved offline — will sync when you reconnect' : mode === 'edit' ? 'Transaction updated' : 'Transaction added');
      if (andAnother) {
        reset({ ...form.getValues(), amount: '', merchant: '', description: '', notes: '', tags: '' });
        amountRef.current?.focus();
      } else onDone();
    })();

  if (!activeAccounts.length && !accs.isLoading) {
    return (
      <div className="py-6 text-center text-[14px] text-fg-muted">
        Create an account first (for example “Cash” or your bank) — then you can record transactions.
      </div>
    );
  }

  const { ref: amountRegRef, ...amountReg } = register('amount');
  const noCategories = !cats.isLoading && categories.filter((c) => !c.is_archived && c.category_type === catType).length === 0;
  const sym = currencySymbol(profile.data?.currency);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
      className="space-y-4"
    >
      <Controller
        control={control}
        name="type"
        render={({ field }) => (
          <Segmented<FormType>
            className="w-full"
            value={field.value}
            onChange={(t) => {
              field.onChange(t);
              const cur = categories.find((c) => c.id === form.getValues('category_id'));
              if (cur && cur.category_type !== (t === 'income' ? 'income' : 'expense')) setValue('category_id', null);
            }}
            options={[
              { value: 'expense', label: 'Expense' },
              { value: 'income', label: 'Income' },
              { value: 'transfer', label: 'Transfer' },
              { value: 'refund', label: 'Refund' },
            ]}
          />
        )}
      />

      <div>
        <div className={cn('flex items-baseline gap-1 rounded-2xl border bg-surface-2/60 px-4 py-3 focus-within:border-border-strong', formState.errors.amount ? 'border-danger' : 'border-border')}>
          <span className="text-2xl font-medium text-fg-subtle">{sym}</span>
          <input
            {...amountReg}
            ref={(el) => {
              amountRegRef(el);
              amountRef.current = el;
            }}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            aria-label="Amount"
            aria-invalid={!!formState.errors.amount}
            className="num w-full bg-transparent text-3xl font-semibold tracking-tight outline-none placeholder:text-fg-subtle/60"
          />
        </div>
        {formState.errors.amount && <p className="mt-1 text-[12px] text-danger">{formState.errors.amount.message}</p>}
        {type === 'refund' && <p className="mt-1 text-[12px] text-fg-subtle">Refunds reduce spending in the chosen category and add money back to the account.</p>}
        {type === 'transfer' && <p className="mt-1 text-[12px] text-fg-subtle">Transfers move money between your accounts (e.g. paying a credit-card bill). They are never counted as income or expenses.</p>}
      </div>

      {type !== 'transfer' && noCategories && <NoCategoriesHint onDone={onDone} />}
      {type !== 'transfer' && !noCategories && (
        <Field label="Category" error={formState.errors.category_id?.message}>
          {recentCats.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {recentCats.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setValue('category_id', c.id, { shouldValidate: true })}
                  className={cn(
                    'flex items-center gap-1.5 rounded-full border py-1 pr-3 pl-1 text-[13px] transition-colors',
                    categoryId === c.id ? 'border-fg bg-fg text-bg' : 'border-border bg-surface hover:bg-surface-2',
                  )}
                >
                  <CategoryIcon icon={c.icon} color={c.color} size="sm" className="h-6 w-6 rounded-full" />
                  {c.name}
                </button>
              ))}
            </div>
          )}
          <Controller
            control={control}
            name="category_id"
            render={({ field }) => <CategorySelect categories={categories} type={catType} value={field.value} onChange={field.onChange} aria-invalid={!!formState.errors.category_id} />}
          />
        </Field>
      )}

      {type === 'transfer' ? (
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <Field label="From" error={formState.errors.account_id?.message}>
            <Controller control={control} name="account_id" render={({ field }) => <AccountSelect accounts={accounts} value={field.value} onChange={(v) => field.onChange(v ?? '')} />} />
          </Field>
          <Button
            variant="ghost"
            size="icon"
            className="mb-0.5"
            aria-label="Swap accounts"
            onClick={() => {
              const a = form.getValues('account_id');
              const b = form.getValues('to_account_id');
              if (b) {
                setValue('account_id', b);
                setValue('to_account_id', a);
              }
            }}
          >
            <ArrowRightLeft />
          </Button>
          <Field label="To" error={formState.errors.to_account_id?.message}>
            <Controller control={control} name="to_account_id" render={({ field }) => <AccountSelect accounts={accounts} value={field.value} onChange={field.onChange} exclude={watch('account_id')} />} />
          </Field>
        </div>
      ) : (
        <Field label="Account" error={formState.errors.account_id?.message}>
          <Controller
            control={control}
            name="account_id"
            render={({ field }) => (
              <>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {recentAccounts.map((a: Account) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => field.onChange(a.id)}
                      className={cn('rounded-full border px-3 py-1 text-[13px] transition-colors', field.value === a.id ? 'border-fg bg-fg text-bg' : 'border-border bg-surface hover:bg-surface-2')}
                    >
                      {a.name}
                    </button>
                  ))}
                </div>
                {activeAccounts.length > 4 && <AccountSelect accounts={accounts} value={field.value} onChange={(v) => field.onChange(v ?? '')} />}
              </>
            )}
          />
        </Field>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" error={formState.errors.date?.message}>
          <Input type="date" {...register('date')} max="2200-12-31" />
        </Field>
        <Field label={type === 'income' ? 'From (payer)' : 'Merchant'}>
          <Input placeholder={type === 'income' ? 'Employer, client…' : 'Shop or app'} {...register('merchant')} />
        </Field>
      </div>
      <Field label="Description">
        <Input placeholder="What was it for?" {...register('description')} />
      </Field>

      <button type="button" className="flex items-center gap-1 text-[13px] font-medium text-fg-muted hover:text-fg" onClick={() => setMore((m) => !m)}>
        {more ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />} {more ? 'Fewer details' : 'More details'}
      </button>
      {more && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Payment method">
              <Select {...register('payment_method')}>
                <option value="">—</option>
                {Object.entries(PAYMENT_METHOD_LABELS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Tags" hint="Comma separated">
              <Input placeholder="trip, work" {...register('tags')} />
            </Field>
          </div>
          <Field label="Notes">
            <Textarea rows={2} {...register('notes')} />
          </Field>
        </div>
      )}

      <div className="safe-bottom sticky bottom-0 -mx-5 flex gap-2 border-t border-border bg-surface px-5 pt-3 pb-1">
        {mode !== 'edit' && (
          <Button variant="secondary" className="flex-1" onClick={() => submit(true)} disabled={save.isPending}>
            Save & add another
          </Button>
        )}
        <Button type="submit" variant="primary" className="flex-1" loading={save.isPending}>
          {mode === 'edit' ? 'Save changes' : 'Save'}
        </Button>
      </div>
    </form>
  );
}

function NoCategoriesHint({ onDone }: { onDone: () => void }) {
  const seed = useSeedCategories();
  return (
    <div className="rounded-xl bg-warning-soft p-3 text-[13px] text-warning">
      <p className="font-medium">You don't have any categories yet.</p>
      <p className="mt-0.5 text-fg-muted">Add the starter set (Food, Transport, Shopping…) — you can rename or remove any of them later.</p>
      <Button size="sm" className="mt-2" loading={seed.isPending} onClick={() => seed.mutate(null, { onSuccess: (n) => toast.success(`Added ${n} categories`) })}>
        Add starter categories
      </Button>
      <button type="button" className="mt-2 ml-3 text-[12.5px] font-medium text-fg-muted underline-offset-2 hover:underline" onClick={onDone}>
        Cancel
      </button>
    </div>
  );
}
