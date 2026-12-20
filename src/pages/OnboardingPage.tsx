/** First-login onboarding. Every step can be skipped. */
import { useState } from 'react';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import type { AccountType } from '@/types/domain';
import { ACCOUNT_TYPE_LABELS } from '@/types/domain';
import { STARTER_CATEGORIES } from '@/lib/finance/starterCategories';
import { monthRange, todayInTz } from '@/lib/finance/dates';
import { parseRupeesToPaise } from '@/lib/finance/money';
import { useRepo } from '@/contexts/DataContext';
import { useProfile, useUpdateProfile } from '@/hooks/queries';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Card, Field, Input, Select } from '@/components/ui/primitives';
import { CategoryIcon } from '@/components/common/CategoryIcon';
import { Logo } from '@/components/layout/Logo';
import { cn } from '@/utils/cn';

const SUGGESTED_BUDGETS = ['Eating Out', 'Groceries', 'Coffee', 'Fuel', 'Clothes', 'Entertainment', 'Personal Care'];

export default function OnboardingPage() {
  const repo = useRepo();
  const qc = useQueryClient();
  const profile = useProfile();
  const update = useUpdateProfile();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(profile.data?.full_name ?? '');
  const [timezone, setTimezone] = useState(profile.data?.timezone ?? 'Asia/Kolkata');
  const [acc, setAcc] = useState({ name: 'Cash', type: 'cash' as AccountType, opening: '' });
  const [accounts, setAccounts] = useState<{ name: string; type: AccountType; opening: string }[]>([]);
  const [groups, setGroups] = useState<Set<string>>(new Set(STARTER_CATEGORIES.map((g) => g.name)));
  const [budgets, setBudgets] = useState<Record<string, string>>({});

  /** An account typed in the form but not yet "added" still counts — never drop it silently. */
  const pendingAccount = () => (acc.name.trim() && parseRupeesToPaise(acc.opening || '0') !== null ? [{ ...acc, name: acc.name.trim() }] : []);
  const commitPendingAccount = () => {
    const p = pendingAccount();
    if (p.length && !accounts.some((a) => a.name.toLowerCase() === p[0].name.toLowerCase())) setAccounts((list) => [...list, ...p]);
    setAcc({ name: '', type: 'bank', opening: '' });
  };

  const finish = async () => {
    setBusy(true);
    try {
      await update.mutateAsync({ full_name: name.trim() || null, timezone, currency: 'INR' });
      let firstAccount: string | null = null;
      for (const [i, a] of accounts.entries()) {
        const saved = await repo.saveAccount({
          name: a.name, account_type: a.type, opening_balance_paise: parseRupeesToPaise(a.opening || '0') ?? 0, currency: 'INR', description: null,
          include_in_net_worth: true, is_active: true, sort_order: i,
        });
        firstAccount ??= saved.id;
      }
      if (groups.size) await repo.seedStarterCategories([...groups]);
      const entries = Object.entries(budgets).filter(([, v]) => (parseRupeesToPaise(v) ?? 0) > 0);
      if (entries.length) {
        const cats = await repo.listCategories();
        const r = monthRange(todayInTz(timezone));
        await repo.saveBudgets(
          entries
            .map(([catName, v]) => ({ cat: cats.find((c) => c.name === catName), v }))
            .filter((x) => x.cat)
            .map(({ cat, v }) => ({ category_id: cat!.id, period_start: r.from, period_end: r.to, limit_paise: parseRupeesToPaise(v)!, rollover_enabled: false, is_paused: false })),
        );
      }
      await repo.updateProfile({ onboarding_completed: true, default_account_id: firstAccount });
      await qc.invalidateQueries({ queryKey: ['pp'] });
      toast.success("You're all set");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const steps = ['About you', 'Accounts', 'Categories', 'Budgets'];
  const availableBudgetCats = SUGGESTED_BUDGETS.filter((b) => STARTER_CATEGORIES.some((g) => groups.has(g.name) && (g.name === b || g.children.includes(b))));

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col px-4 py-8">
      <Logo />
      <div className="mt-6 flex gap-2">
        {steps.map((s, i) => (
          <div key={s} className="flex-1">
            <div className={cn('h-1 rounded-full', i <= step ? 'bg-fg' : 'bg-border')} />
            <p className={cn('mt-1.5 text-[11.5px]', i === step ? 'font-medium text-fg' : 'text-fg-subtle')}>{s}</p>
          </div>
        ))}
      </div>

      <Card className="mt-6 p-6">
        {step === 0 && (
          <div className="space-y-4">
            <div>
              <h1 className="text-[20px] font-semibold tracking-tight">Welcome to Sailors Mtracker</h1>
              <p className="mt-1 text-[13.5px] text-fg-muted">A couple of quick choices. You can change everything later in Settings.</p>
            </div>
            <Field label="Your name">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Currency">
                <Select value="INR" disabled><option value="INR">₹ INR</option></Select>
              </Field>
              <Field label="Timezone">
                <Select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                  {['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'UTC'].map((t) => <option key={t}>{t}</option>)}
                </Select>
              </Field>
            </div>
          </div>
        )}
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-[18px] font-semibold">Where does your money live?</h2>
              <p className="mt-1 text-[13.5px] text-fg-muted">Add the accounts you use — cash, bank, UPI wallet, credit card. Add more any time.</p>
            </div>
            {accounts.map((a, i) => (
              <div key={i} className="flex items-center justify-between rounded-xl bg-surface-2/60 px-3 py-2 text-[14px]">
                <span>{a.name} · <span className="text-fg-muted">{ACCOUNT_TYPE_LABELS[a.type]}</span></span>
                <button className="text-[12.5px] text-fg-muted hover:text-danger" onClick={() => setAccounts(accounts.filter((_, j) => j !== i))}>Remove</button>
              </div>
            ))}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Name"><Input value={acc.name} onChange={(e) => setAcc({ ...acc, name: e.target.value })} /></Field>
              <Field label="Type">
                <Select value={acc.type} onChange={(e) => setAcc({ ...acc, type: e.target.value as AccountType })}>
                  {Object.entries(ACCOUNT_TYPE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </Select>
              </Field>
              <Field label={acc.type === 'credit_card' ? 'Currently owed (₹)' : 'Current balance (₹)'} className="col-span-2">
                <Input inputMode="decimal" value={acc.opening} onChange={(e) => setAcc({ ...acc, opening: e.target.value })} placeholder="0" />
              </Field>
            </div>
            <p className="text-[12px] text-fg-subtle">Tip: whatever is typed above is saved when you press Continue, even if you don't press "Add another".</p>
            <Button
              onClick={() => {
                if (!acc.name.trim()) return;
                if (parseRupeesToPaise(acc.opening || '0') === null) return toast.error('Balance must be a number');
                setAccounts([...accounts, { ...acc, name: acc.name.trim() }]);
                setAcc({ name: '', type: 'bank', opening: '' });
              }}
            >
              Add another
            </Button>
          </div>
        )}
        {step === 2 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-[18px] font-semibold">Pick starter categories</h2>
              <p className="mt-1 text-[13.5px] text-fg-muted">Each group comes with useful subcategories (e.g. Food → Coffee, Chicken, Groceries). Rename, add or archive them later.</p>
            </div>
            <div className="flex items-center justify-between text-[12.5px] text-fg-muted">
              <span>{groups.size} of {STARTER_CATEGORIES.length} groups selected — tap a group to include or leave it out.</span>
              <button className="font-medium text-fg hover:underline" onClick={() => setGroups(groups.size === STARTER_CATEGORIES.length ? new Set() : new Set(STARTER_CATEGORIES.map((g) => g.name)))}>
                {groups.size === STARTER_CATEGORIES.length ? 'Clear all' : 'Select all'}
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {STARTER_CATEGORIES.map((g) => {
                const on = groups.has(g.name);
                return (
                  <button
                    key={g.name}
                    onClick={() => {
                      const n = new Set(groups);
                      if (on) n.delete(g.name);
                      else n.add(g.name);
                      setGroups(n);
                    }}
                    className={cn('flex items-center gap-3 rounded-xl border p-2.5 text-left', on ? 'border-fg bg-surface-2/60' : 'border-border')}
                  >
                    <CategoryIcon icon={g.icon} color={g.color} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px] font-medium">{g.name}</span>
                      <span className="block truncate text-[11.5px] text-fg-subtle">{g.children.slice(0, 4).join(', ')}…</span>
                    </span>
                    <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-md border', on ? 'border-fg bg-fg text-bg' : 'border-border-strong')}>{on && <Check className="size-3.5" />}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {step === 3 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-[18px] font-semibold">Set a few monthly budgets</h2>
              <p className="mt-1 text-[13.5px] text-fg-muted">Optional. Leave blank to skip. You'll get alerts at 70%, 85% and when you go over.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {availableBudgetCats.map((c) => (
                <Field key={c} label={c}>
                  <Input inputMode="decimal" placeholder="₹" value={budgets[c] ?? ''} onChange={(e) => setBudgets({ ...budgets, [c]: e.target.value })} />
                </Field>
              ))}
            </div>
            {!availableBudgetCats.length && <p className="text-[13px] text-fg-muted">Add budgets later from the Budgets page.</p>}
          </div>
        )}

        <div className="mt-6 flex items-center justify-between">
          {step > 0 ? <Button variant="ghost" onClick={() => setStep(step - 1)}>Back</Button> : <span />}
          <div className="flex gap-2">
            {step < 3 && step !== 2 && <Button variant="ghost" onClick={() => { if (step === 1) setAcc({ name: '', type: 'bank', opening: '' }); setStep(step + 1); }}>Skip</Button>}
            {step < 3 ? (
              <Button
                variant="primary"
                onClick={() => {
                  if (step === 1) commitPendingAccount();
                  if (step === 2 && groups.size === 0 && !window.confirm('Continue without any categories? You can add them later from the Categories page.')) return;
                  setStep(step + 1);
                }}
              >
                Continue
              </Button>
            ) : (
              <Button variant="primary" onClick={finish} loading={busy}>Finish</Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
