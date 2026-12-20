import { useMemo, useState } from 'react';
import { CircleAlert, CircleCheck, Copy, FileUp, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import type { TransactionDraft } from '@/types/domain';
import { IMPORT_FIELDS, guessMapping, parseCsv, summariseImport, validateImport, type ColumnMapping, type ImportRow, type ParsedCsv } from '@/lib/finance/csv';
import { formatDate } from '@/lib/finance/dates';
import { useAccounts, useBulkCreateTransactions, useCategories, useProfile } from '@/hooks/queries';
import { useRepo } from '@/contexts/DataContext';
import { uuid } from '@/services/queryUtils';
import { downloadText } from '@/utils/download';
import { Dialog } from '@/components/ui/overlays';
import { Badge, Button, Field, Select } from '@/components/ui/primitives';
import { AccountSelect, CategorySelect } from '@/components/common/Pickers';
import { Money } from '@/components/common/Money';
import { buildCategoryIndex } from '@/lib/finance/ledger';
import { cn } from '@/utils/cn';

const SAMPLE = `Date,Description,Merchant,Amount,Category,Account
19/12/2026,Morning coffee,Starbucks,-180,Coffee,UPI Wallet
18/12/2026,Weekly groceries,DMart,-1250.50,Groceries,HDFC Bank
01/12/2026,Salary,Acme Technologies,65000,Salary,HDFC Bank
`;

export function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const cats = useCategories();
  const accs = useAccounts();
  const profile = useProfile();
  const repo = useRepo();
  const bulk = useBulkCreateTransactions();
  const [step, setStep] = useState<'upload' | 'map' | 'preview'>('upload');
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedCsv | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [accountId, setAccountId] = useState<string | null>(null);
  const [fallbackCat, setFallbackCat] = useState<string | null>(null);
  const [dateOrder, setDateOrder] = useState<'DMY' | 'MDY'>('DMY');
  const [negativeIsExpense, setNegativeIsExpense] = useState(true);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<'all' | 'issues'>('all');

  const categories = useMemo(() => cats.data ?? [], [cats.data]);
  const accounts = useMemo(() => accs.data ?? [], [accs.data]);
  const idx = useMemo(() => buildCategoryIndex(categories), [categories]);

  const reset = () => {
    setStep('upload');
    setParsed(null);
    setRows([]);
    setFileName('');
    setMapping({});
  };

  const onFile = async (f: File) => {
    if (f.size > 10 * 1024 * 1024) return toast.error('File is larger than 10 MB');
    const text = await f.text();
    const p = parseCsv(text);
    if (!p.headers.length || !p.rows.length) return toast.error('No rows found. The first line must contain column headers.');
    setFileName(f.name);
    setParsed(p);
    setMapping(guessMapping(p.headers));
    setAccountId((a) => a ?? profile.data?.default_account_id ?? accounts.find((x) => x.is_active)?.id ?? null);
    setFallbackCat((c) => c ?? categories.find((x) => x.name === 'Uncategorised')?.id ?? null);
    setStep('map');
  };

  const buildPreview = async () => {
    if (!parsed || !accountId) return;
    setBusy(true);
    try {
      // Pre-validate without duplicates to find the date span, then load existing transactions in that span
      const first = validateImport(parsed, { mapping, categories, accounts, defaultAccountId: accountId, fallbackCategoryId: fallbackCat, timeZone: profile.data?.timezone ?? 'Asia/Kolkata', dateOrder, negativeIsExpense, existing: [] });
      const dates = first.filter((r) => r.value).map((r) => r.value!.transaction_date).sort();
      const existing = dates.length ? await repo.listTransactionsInRange({ from: dates[0], to: dates[dates.length - 1] }) : [];
      setRows(validateImport(parsed, { mapping, categories, accounts, defaultAccountId: accountId, fallbackCategoryId: fallbackCat, timeZone: profile.data?.timezone ?? 'Asia/Kolkata', dateOrder, negativeIsExpense, existing }));
      setStep('preview');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const summary = summariseImport(rows);
  const visible = filter === 'issues' ? rows.filter((r) => !r.valid || r.duplicate !== 'none' || r.warnings.length) : rows;

  const confirm = async () => {
    const drafts: TransactionDraft[] = rows
      .filter((r) => r.include && r.value)
      .map((r) => ({
        id: uuid(),
        ...r.value!,
        transfer_from_account_id: null,
        transfer_to_account_id: null,
        transfer_group_id: null,
        recurring_id: null,
        recurring_occurrence: null,
        refund_of_id: null,
      }));
    if (!drafts.length) return;
    const n = await bulk.mutateAsync(drafts);
    toast.success(`Imported ${n} transaction${n === 1 ? '' : 's'}`);
    reset();
    onOpenChange(false);
  };

  const hasAmount = !!(mapping.amount || mapping.debit || mapping.credit);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
      title="Import transactions from CSV"
      description={step === 'upload' ? 'Nothing is imported until you review a preview and confirm.' : fileName}
      size={step === 'preview' ? 'xl' : 'lg'}
      footer={
        step === 'map' ? (
          <>
            <Button variant="ghost" onClick={reset}>
              Back
            </Button>
            <Button variant="primary" onClick={buildPreview} loading={busy} disabled={!mapping.date || !hasAmount || !accountId}>
              Preview
            </Button>
          </>
        ) : step === 'preview' ? (
          <>
            <Button variant="ghost" onClick={() => setStep('map')}>
              Back to mapping
            </Button>
            <Button variant="primary" onClick={confirm} loading={bulk.isPending} disabled={!summary.selected}>
              Import {summary.selected} transaction{summary.selected === 1 ? '' : 's'}
            </Button>
          </>
        ) : undefined
      }
    >
      {step === 'upload' && (
        <div className="space-y-4">
          <label
            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border-strong px-6 py-10 text-center hover:bg-surface-2/60"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files[0];
              if (f) onFile(f);
            }}
          >
            <FileUp className="size-7 text-fg-subtle" />
            <span className="font-medium">Choose a CSV file or drop it here</span>
            <span className="text-[12.5px] text-fg-muted">Bank exports with Debit/Credit columns work too. Max 10 MB.</span>
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          </label>
          <div className="rounded-xl bg-surface-2/60 p-3 text-[12.5px] text-fg-muted">
            <p className="font-medium text-fg">Expected format</p>
            <p className="mt-1">A header row, then one transaction per row. Dates like 19/12/2026, 2026-12-19 or 19 Dec 2026. Negative amounts are treated as expenses (you can flip this).</p>
            <Button size="sm" variant="link" className="mt-1" onClick={() => downloadText('sailors-mtracker-import-template.csv', SAMPLE)}>
              Download a template
            </Button>
          </div>
        </div>
      )}

      {step === 'map' && parsed && (
        <div className="space-y-5">
          <div>
            <p className="mb-2 text-[13px] font-medium">Match your columns</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {IMPORT_FIELDS.map((f) => (
                <Field key={f.key} label={`${f.label}${f.key === 'date' ? ' *' : ''}`} hint={f.hint}>
                  <Select value={mapping[f.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value || undefined })}>
                    <option value="">— not in file —</option>
                    {parsed.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
            </div>
          </div>
          <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
            <Field label="Default account" hint="Used when a row has no (or an unknown) account">
              <AccountSelect accounts={accounts} value={accountId} onChange={setAccountId} />
            </Field>
            <Field label="Fallback category" hint="Used when a category isn't recognised">
              <CategorySelect categories={categories} value={fallbackCat} onChange={setFallbackCat} allowNone />
            </Field>
            <Field label="Date order for ambiguous dates">
              <Select value={dateOrder} onChange={(e) => setDateOrder(e.target.value as 'DMY' | 'MDY')}>
                <option value="DMY">Day/Month/Year (India)</option>
                <option value="MDY">Month/Day/Year (US)</option>
              </Select>
            </Field>
            <Field label="Signed amounts">
              <Select value={negativeIsExpense ? 'neg' : 'pos'} onChange={(e) => setNegativeIsExpense(e.target.value === 'neg')}>
                <option value="neg">Negative = expense, positive = income</option>
                <option value="pos">Positive = expense, negative = income</option>
              </Select>
            </Field>
          </div>
          {parsed.errors.length > 0 && (
            <div className="rounded-xl bg-warning-soft p-3 text-[12.5px] text-warning">
              <p className="font-medium">The file has formatting problems:</p>
              {parsed.errors.slice(0, 5).map((e) => (
                <p key={e}>{e}</p>
              ))}
            </div>
          )}
          <p className="text-[12.5px] text-fg-muted">{parsed.rows.length} rows detected.</p>
        </div>
      )}

      {step === 'preview' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <Badge tone="positive"><CircleCheck className="size-3" />{summary.valid} valid</Badge>
            <Badge tone="danger"><CircleAlert className="size-3" />{summary.invalid} invalid</Badge>
            <Badge tone="warning"><Copy className="size-3" />{summary.duplicates} possible duplicates</Badge>
            <Badge tone="info"><TriangleAlert className="size-3" />{summary.warnings} with warnings</Badge>
            <span className="ml-auto flex gap-1">
              <Button size="sm" variant={filter === 'all' ? 'secondary' : 'ghost'} onClick={() => setFilter('all')}>All</Button>
              <Button size="sm" variant={filter === 'issues' ? 'secondary' : 'ghost'} onClick={() => setFilter('issues')}>Issues only</Button>
            </span>
          </div>
          <p className="text-[12.5px] text-fg-muted">Duplicates (same date, amount, type and description as an existing or earlier row) are unticked by default — tick them if they really are separate transactions.</p>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-[13px]">
              <thead className="bg-surface-2/70 text-left text-[12px] text-fg-muted">
                <tr>
                  <th className="w-8 px-3 py-2"></th>
                  <th className="px-2 py-2">Row</th>
                  <th className="px-2 py-2">Date</th>
                  <th className="px-2 py-2">Type</th>
                  <th className="px-2 py-2 text-right">Amount</th>
                  <th className="px-2 py-2">Category</th>
                  <th className="px-2 py-2">Description</th>
                  <th className="px-2 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {visible.slice(0, 500).map((r) => (
                  <tr key={r.rowNumber} className={cn('border-t border-border', !r.valid && 'bg-danger-soft/40')}>
                    <td className="px-3 py-1.5">
                      <input
                        type="checkbox"
                        className="size-4"
                        aria-label={`Include row ${r.rowNumber}`}
                        disabled={!r.valid}
                        checked={r.include}
                        onChange={(e) => setRows((rs) => rs.map((x) => (x.rowNumber === r.rowNumber ? { ...x, include: e.target.checked } : x)))}
                      />
                    </td>
                    <td className="num px-2 py-1.5 text-fg-subtle">{r.rowNumber}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{r.value ? formatDate(r.value.transaction_date) : '—'}</td>
                    <td className="px-2 py-1.5 capitalize">{r.value?.transaction_type ?? '—'}</td>
                    <td className="px-2 py-1.5 text-right">{r.value ? <Money paise={r.value.amount_paise} decimals="always" /> : '—'}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{r.value ? idx.pathOf(r.value.category_id) : '—'}</td>
                    <td className="max-w-56 truncate px-2 py-1.5">{r.value?.description || r.value?.merchant || ''}</td>
                    <td className="px-2 py-1.5 text-[12px]">
                      {r.errors.map((e) => (
                        <span key={e} className="block text-danger">{e}</span>
                      ))}
                      {r.duplicate !== 'none' && <span className="block text-warning">{r.duplicate === 'existing' ? 'Already recorded' : 'Duplicate row in file'}</span>}
                      {r.warnings.map((w) => (
                        <span key={w} className="block text-fg-muted">{w}</span>
                      ))}
                      {r.valid && !r.warnings.length && r.duplicate === 'none' && <span className="text-positive">OK</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visible.length > 500 && <p className="text-[12px] text-fg-muted">Showing the first 500 rows; all {visible.length} are included in the import as selected.</p>}
        </div>
      )}
    </Dialog>
  );
}
