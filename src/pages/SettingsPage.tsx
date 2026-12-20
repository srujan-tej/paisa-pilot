import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Bell, Database, Download, Lock, Moon, Palette, ShieldCheck, Trash2, User, X, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useAccounts, useBalances, useNotificationPrefs, useProfile, useUpdatePrefs, useUpdateProfile } from '@/hooks/queries';
import { useData, useRepo } from '@/contexts/DataContext';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme, type ThemePref } from '@/contexts/ThemeContext';
import { browserNotificationsSupported, requestNotificationPermission, showBrowserNotification } from '@/hooks/useBrowserNotifications';
import { getPushSubscription, pushConfigured, pushSupported, subscribePush, unsubscribePush } from '@/services/push';
import { accountsCsv, budgetsCsv, categoriesCsv, recurringCsv, transactionsCsv } from '@/services/exporters';
import { getSupabase } from '@/services/supabaseClient';
import { downloadText } from '@/utils/download';
import { AccountSelect } from '@/components/common/Pickers';
import { Badge, Button, Card, CardBody, CardHeader, Field, Input, Segmented, Select } from '@/components/ui/primitives';
import { ConfirmDialog, Switch } from '@/components/ui/overlays';
import type { Profile } from '@/types/domain';

const TIMEZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Tokyo', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney', 'UTC'];

function Row({ title, desc, children }: { title: string; desc?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-medium">{title}</p>
        {desc && <p className="text-[12.5px] text-fg-muted">{desc}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-[22px] font-semibold tracking-tight">Settings</h1>
      <ProfileSection />
      <AppearanceSection />
      <NotificationSection />
      <DataSection />
      <PrivacySection />
    </div>
  );
}

function ProfileSection() {
  const profile = useProfile();
  const accs = useAccounts();
  const update = useUpdateProfile();
  const { user } = useAuth();
  const { mode } = useData();
  const [name, setName] = useState('');
  useEffect(() => setName(profile.data?.full_name ?? ''), [profile.data?.full_name]);
  const p = profile.data;
  if (!p) return null;
  const set = (patch: Partial<Profile>) => update.mutate(patch, { onSuccess: () => toast.success('Saved') });
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><User className="size-4" />Profile & preferences</span>} />
      <CardBody className="divide-y divide-border">
        <div className="grid gap-3 pb-3 sm:grid-cols-2">
          <Field label="Name">
            <div className="flex gap-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} />
              <Button onClick={() => set({ full_name: name.trim() || null })} disabled={name === (p.full_name ?? '')}>Save</Button>
            </div>
          </Field>
          <Field label="Email">
            <Input value={mode === 'demo' ? 'Demo mode — no account' : user?.email ?? ''} disabled />
          </Field>
        </div>
        <div className="grid gap-3 py-3 sm:grid-cols-2">
          <Field label="Currency" hint="INR for now; designed for more currencies later.">
            <Select value={p.currency} onChange={(e) => set({ currency: e.target.value })}>
              <option value="INR">₹ Indian Rupee (INR)</option>
            </Select>
          </Field>
          <Field label="Timezone" hint="Month boundaries and 'today' use this timezone.">
            <Select value={p.timezone} onChange={(e) => set({ timezone: e.target.value })}>
              {[...new Set([p.timezone, ...TIMEZONES])].map((t) => <option key={t} value={t}>{t}</option>)}
            </Select>
          </Field>
          <Field label="Date format">
            <Select value={p.date_format} onChange={(e) => set({ date_format: e.target.value as Profile['date_format'] })}>
              <option value="dd MMM yyyy">19 Dec 2026</option>
              <option value="dd/MM/yyyy">19/12/2026</option>
              <option value="yyyy-MM-dd">2026-12-19</option>
            </Select>
          </Field>
          <Field label="Default transaction account" hint="Pre-selected when you add a transaction (recently used accounts take priority).">
            <AccountSelect accounts={accs.data ?? []} value={p.default_account_id} onChange={(v) => set({ default_account_id: v })} allowAll placeholder="None" />
          </Field>
        </div>
        <Row title="Monthly report reminder" desc="Shows a reminder in the first days of each month to review last month's report.">
          <Switch checked={p.monthly_report_reminder} onCheckedChange={(v) => set({ monthly_report_reminder: v })} label="Monthly report reminder" />
        </Row>
      </CardBody>
    </Card>
  );
}

function AppearanceSection() {
  const { theme, setTheme } = useTheme();
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><Palette className="size-4" />Appearance</span>} />
      <CardBody>
        <Row title="Theme" desc="System follows your device setting.">
          <Segmented<ThemePref> value={theme} onChange={setTheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: <span className="flex items-center gap-1"><Moon className="size-3.5" />Dark</span> }, { value: 'system', label: 'System' }]} />
        </Row>
      </CardBody>
    </Card>
  );
}

function NotificationSection() {
  const prefs = useNotificationPrefs();
  const update = useUpdatePrefs();
  const { mode } = useData();
  const [newT, setNewT] = useState('');
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>(browserNotificationsSupported() ? Notification.permission : 'unsupported');
  const [pushOn, setPushOn] = useState(false);
  useEffect(() => {
    getPushSubscription().then((s) => setPushOn(!!s)).catch(() => {});
  }, []);
  const p = prefs.data;
  if (!p) return null;
  const thresholds = [...p.alert_thresholds].sort((a, b) => a - b);
  const setThresholds = (t: number[]) => update.mutate({ alert_thresholds: [...new Set(t)].sort((a, b) => a - b) }, { onSuccess: () => toast.success('Alert thresholds saved') });

  const toggleBrowser = async (on: boolean) => {
    if (on) {
      const r = await requestNotificationPermission();
      setPerm(r);
      if (r !== 'granted') return toast.error('Notifications are blocked in your browser settings.');
      showBrowserNotification('Sailors Mtracker notifications are on', 'You will see budget alerts here while the app is open.', 'pp-test');
    }
    update.mutate({ browser_notifications_enabled: on });
  };

  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><Bell className="size-4" />Notifications & budget alerts</span>} />
      <CardBody className="divide-y divide-border">
        <Row title="In-app alerts" desc="Record budget alerts in the notification centre.">
          <Switch checked={p.in_app_enabled} onCheckedChange={(v) => update.mutate({ in_app_enabled: v })} label="In-app alerts" />
        </Row>
        <div className="py-3">
          <p className="text-[14px] font-medium">Budget alert thresholds</p>
          <p className="text-[12.5px] text-fg-muted">Each threshold fires once per budget period, only when it's crossed. Going over the limit always triggers an overspending alert.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {thresholds.map((t) => (
              <Badge key={t} tone={t >= 100 ? 'danger' : t >= 70 ? 'warning' : 'info'} className="py-1 pr-1 text-[13px]">
                {t}%{t === 50 ? ' (info)' : t === 70 ? ' (approaching)' : t === 85 ? ' (warning)' : t === 100 ? ' (exhausted)' : ''}
                <button aria-label={`Remove ${t}%`} className="rounded-full p-0.5 hover:bg-black/10" onClick={() => setThresholds(thresholds.filter((x) => x !== t))}>
                  <X className="size-3" />
                </button>
              </Badge>
            ))}
            <form
              className="flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                const n = Math.round(Number(newT));
                if (!n || n < 1 || n > 100) return toast.error('Enter a percentage between 1 and 100');
                setThresholds([...thresholds, n]);
                setNewT('');
              }}
            >
              <Input className="h-8 w-20" inputMode="numeric" placeholder="e.g. 90" value={newT} onChange={(e) => setNewT(e.target.value)} aria-label="New threshold" />
              <Button size="sm" type="submit"><Plus /> Add</Button>
            </form>
            <Button size="sm" variant="ghost" onClick={() => setThresholds([50, 70, 85, 100])}>Reset to default</Button>
          </div>
        </div>
        <Row title="Recurring payment reminders" desc="Show reminders when a schedule is due.">
          <Switch checked={p.recurring_reminders} onCheckedChange={(v) => update.mutate({ recurring_reminders: v })} label="Recurring reminders" />
        </Row>
        <Row
          title="Browser notifications"
          desc={perm === 'unsupported' ? 'Not supported in this browser.' : perm === 'denied' ? 'Blocked — allow notifications for this site in your browser settings.' : 'Pop-up alerts while Sailors Mtracker is open. Permission is requested only when you switch this on.'}
        >
          <Switch checked={p.browser_notifications_enabled && perm === 'granted'} disabled={perm === 'unsupported'} onCheckedChange={toggleBrowser} label="Browser notifications" />
        </Row>
        <Row
          title="Background push (app closed)"
          desc={
            mode === 'demo'
              ? 'Not available in demo mode.'
              : !pushConfigured
                ? 'Not configured yet. Needs VAPID keys, the send-push Edge Function and a database webhook — see README → Background push.'
                : !pushSupported()
                  ? 'This browser does not support Web Push (on iPhone, install the app to the Home Screen first).'
                  : 'Receive alerts even when the app is closed, on this device.'
          }
        >
          <Switch
            checked={pushOn}
            disabled={mode === 'demo' || !pushConfigured || !pushSupported()}
            label="Background push"
            onCheckedChange={async (on) => {
              try {
                if (on) {
                  const r = await requestNotificationPermission();
                  if (r !== 'granted') throw new Error('Notification permission was not granted.');
                  await subscribePush();
                } else await unsubscribePush();
                setPushOn(on);
                toast.success(on ? 'Push enabled on this device' : 'Push disabled on this device');
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}
          />
        </Row>
      </CardBody>
    </Card>
  );
}

function DataSection() {
  const repo = useRepo();
  const bals = useBalances();
  const { mode, exitDemo, resetDemo } = useData();
  const { signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<null | 'data' | 'account'>(null);
  const [typed, setTyped] = useState('');
  const stamp = new Date().toISOString().slice(0, 10);

  const exportAll = async (which: 'transactions' | 'categories' | 'accounts' | 'budgets' | 'recurring' | 'all') => {
    setBusy(true);
    try {
      const b = await repo.exportAll();
      const balances = new Map((bals.data ?? []).map((x) => [x.account_id, x]));
      const files: Record<string, string> = {
        transactions: transactionsCsv(b.transactions, b.categories, b.accounts),
        categories: categoriesCsv(b.categories),
        accounts: accountsCsv(b.accounts, balances),
        budgets: budgetsCsv(b.budgets, b.categories),
        recurring: recurringCsv(b.recurring, b.categories, b.accounts),
      };
      if (which === 'all') {
        for (const [k, v] of Object.entries(files)) downloadText(`sailors-mtracker-${k}-${stamp}.csv`, v);
        downloadText(`sailors-mtracker-backup-${stamp}.json`, JSON.stringify({ exported_at: new Date().toISOString(), format: 'paisa-pilot/1', ...b }, null, 2), 'application/json');
      } else downloadText(`sailors-mtracker-${which}-${stamp}.csv`, files[which]);
      toast.success('Export ready');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><Database className="size-4" />Your data</span>} />
      <CardBody className="divide-y divide-border">
        <div className="pb-3">
          <p className="text-[14px] font-medium">Export</p>
          <p className="text-[12.5px] text-fg-muted">CSV files open in Excel or Google Sheets. "Everything" also saves a JSON backup.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="primary" loading={busy} onClick={() => exportAll('all')}><Download /> Everything</Button>
            {(['transactions', 'categories', 'accounts', 'budgets', 'recurring'] as const).map((k) => (
              <Button key={k} size="sm" onClick={() => exportAll(k)} disabled={busy} className="capitalize">{k}</Button>
            ))}
          </div>
        </div>
        <Row title="Import transactions" desc="Bring in history from a CSV file, with preview and duplicate checks.">
          <Link to="/transactions"><Button size="sm">Open import</Button></Link>
        </Row>
        {mode === 'demo' ? (
          <>
            <Row title="Reset demo data" desc="Regenerate the sample data.">
              <Button size="sm" onClick={() => { resetDemo(); toast.success('Demo data reset'); }}>Reset</Button>
            </Row>
            <Row title="Leave demo mode" desc="Demo data stays in this browser until you reset it; it is never uploaded.">
              <Button size="sm" onClick={exitDemo}>Exit demo</Button>
            </Row>
          </>
        ) : (
          <>
            <Row title="Delete all financial data" desc="Removes every transaction, budget, category and account. Your login stays.">
              <Button size="sm" variant="danger-ghost" onClick={() => setConfirm('data')}><Trash2 /> Delete data</Button>
            </Row>
            <Row title="Delete account" desc="Deletes your login and all data permanently. Requires the delete-account Edge Function (README).">
              <Button size="sm" variant="danger-ghost" onClick={() => setConfirm('account')}><Trash2 /> Delete account</Button>
            </Row>
          </>
        )}
      </CardBody>
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => { if (!o) { setConfirm(null); setTyped(''); } }}
        title={confirm === 'account' ? 'Delete your account permanently?' : 'Delete all financial data?'}
        confirmLabel={confirm === 'account' ? 'Delete account' : 'Delete everything'}
        loading={busy}
        description={
          <div className="space-y-2">
            <p>This cannot be undone. Export a backup first if you might need it.</p>
            <p>Type <strong className="text-fg">DELETE</strong> to confirm.</p>
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type DELETE to confirm" />
          </div>
        }
        onConfirm={async () => {
          if (typed !== 'DELETE') {
            toast.error('Type DELETE to confirm');
            return;
          }
          setBusy(true);
          try {
            if (confirm === 'data') {
              await repo.deleteAllData();
              toast.success('All financial data deleted');
              window.location.assign(import.meta.env.BASE_URL);
            } else {
              const { error } = await getSupabase().functions.invoke('delete-account', { method: 'POST' });
              if (error) throw new Error('Account deletion is not set up on the server yet (deploy the delete-account Edge Function). Your data was not changed.');
              toast.success('Account deleted');
              await signOut();
            }
          } catch (e) {
            toast.error((e as Error).message);
          } finally {
            setBusy(false);
            setConfirm(null);
            setTyped('');
          }
        }}
      />
    </Card>
  );
}

function PrivacySection() {
  const { mode } = useData();
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><ShieldCheck className="size-4" />Privacy & security</span>} />
      <CardBody className="space-y-2 text-[13.5px] text-fg-muted">
        {mode === 'demo' ? (
          <p className="flex gap-2"><Lock className="mt-0.5 size-4 shrink-0" />Demo mode stores sample data only in this browser's local storage. Nothing is sent to any server.</p>
        ) : (
          <>
            <p className="flex gap-2"><Lock className="mt-0.5 size-4 shrink-0" />Your data is stored in your own Supabase project. Row Level Security ensures each signed-in user can only read and change their own rows — enforced by the database, not just the app.</p>
            <p className="flex gap-2"><Lock className="mt-0.5 size-4 shrink-0" />The app only ever uses the public (publishable/anon) key. Secret keys are never shipped to the browser.</p>
          </>
        )}
        <p className="flex gap-2"><Lock className="mt-0.5 size-4 shrink-0" />Insights are computed with transparent rules on your device. No financial data is sent to AI services or third parties.</p>
        <p className="flex gap-2"><Lock className="mt-0.5 size-4 shrink-0" />Sailors Mtracker never connects to banks or UPI. Imports only happen from files you choose.</p>
      </CardBody>
    </Card>
  );
}
