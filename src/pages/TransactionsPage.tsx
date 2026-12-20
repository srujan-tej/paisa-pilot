import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight, Download, Filter, Plus, Search, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import type { Transaction, TransactionType } from '@/types/domain';
import type { SortKey, TransactionQuery } from '@/services/repository';
import { useAccounts, useCategories, useTransactionQuery } from '@/hooks/queries';
import { useRepo } from '@/contexts/DataContext';
import { useQuickAdd } from '@/contexts/QuickAddContext';
import { buildCategoryIndex, expenseContribution, incomeContribution } from '@/lib/finance/ledger';
import { formatDate, isValidISODate } from '@/lib/finance/dates';
import { parseRupeesToPaise } from '@/lib/finance/money';
import { transactionsCsv } from '@/services/exporters';
import { downloadText } from '@/utils/download';
import { TransactionRow } from '@/components/transactions/TransactionList';
import { ImportDialog } from '@/components/transactions/ImportDialog';
import { AccountSelect, CategorySelect } from '@/components/common/Pickers';
import { Money } from '@/components/common/Money';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, Skeleton } from '@/components/ui/primitives';
import { cn } from '@/utils/cn';

const PAGE_SIZE = 50;

export default function TransactionsPage() {
  const [params, setParams] = useSearchParams();
  const cats = useCategories();
  const accs = useAccounts();
  const repo = useRepo();
  const { open } = useQuickAdd();
  const searchRef = useRef<HTMLInputElement>(null);
  const [showFilters, setShowFilters] = useState(() => ['from', 'to', 'account', 'type', 'min', 'max'].some((k) => params.has(k)));
  const [importOpen, setImportOpen] = useState(false);
  const [searchInput, setSearchInput] = useState(params.get('q') ?? '');
  const [exporting, setExporting] = useState(false);

  const get = (k: string) => params.get(k) || '';
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  // Debounced search
  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get('q') ?? '') !== searchInput) set({ q: searchInput || null });
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  // "/" focuses search
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, []);

  const categories = useMemo(() => cats.data ?? [], [cats.data]);
  const accounts = useMemo(() => accs.data ?? [], [accs.data]);
  const categoryId = get('category');
  const categoryIds = useMemo(() => {
    if (!categoryId || categoryId === 'none') return undefined;
    return [...buildCategoryIndex(categories).descendantsOf(categoryId)];
  }, [categoryId, categories]);

  const page = Number(get('page') || 0);
  const minP = get('min') ? parseRupeesToPaise(get('min')) : null;
  const maxP = get('max') ? parseRupeesToPaise(get('max')) : null;
  const query: TransactionQuery = {
    search: get('q') || undefined,
    from: isValidISODate(get('from')) ? get('from') : undefined,
    to: isValidISODate(get('to')) ? get('to') : undefined,
    categoryIds,
    accountId: get('account') || undefined,
    types: get('type') ? (get('type').split(',') as TransactionType[]) : undefined,
    minPaise: minP ?? undefined,
    maxPaise: maxP ?? undefined,
    sort: (get('sort') as SortKey) || 'date_desc',
    page,
    pageSize: PAGE_SIZE,
  };
  const q = useTransactionQuery(query);
  const rows = useMemo(() => q.data?.rows ?? [], [q.data]);
  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const activeFilters = [
    categoryId && { key: 'category', label: buildCategoryIndex(categories).pathOf(categoryId) },
    get('account') && { key: 'account', label: accounts.find((a) => a.id === get('account'))?.name ?? 'Account' },
    get('type') && { key: 'type', label: get('type') },
    (get('from') || get('to')) && { key: 'range', label: `${get('from') ? formatDate(get('from'), 'dd MMM') : '…'} – ${get('to') ? formatDate(get('to'), 'dd MMM') : '…'}` },
    (get('min') || get('max')) && { key: 'amount', label: `₹${get('min') || '0'} – ${get('max') ? '₹' + get('max') : 'any'}` },
  ].filter(Boolean) as { key: string; label: string }[];

  const clearFilter = (key: string) => {
    if (key === 'range') set({ from: null, to: null });
    else if (key === 'amount') set({ min: null, max: null });
    else set({ [key]: null });
  };

  const grouped = useMemo(() => {
    if (!query.sort?.startsWith('date')) return [{ date: null as string | null, items: rows }];
    const m = new Map<string, Transaction[]>();
    for (const t of rows) {
      if (!m.has(t.transaction_date)) m.set(t.transaction_date, []);
      m.get(t.transaction_date)!.push(t);
    }
    return [...m.entries()].map(([date, items]) => ({ date, items }));
  }, [rows, query.sort]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all: Transaction[] = [];
      for (let p = 0; ; p++) {
        const r = await repo.queryTransactions({ ...query, page: p, pageSize: 1000 });
        all.push(...r.rows.filter((t) => !all.some((x) => x.id === t.id)));
        if (r.rows.length < 1000 || all.length >= r.total) break;
      }
      downloadText(`sailors-mtracker-transactions-${new Date().toISOString().slice(0, 10)}.csv`, transactionsCsv(all, categories, accounts));
      toast.success(`Exported ${all.length} transactions`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Transactions</h1>
          <p className="text-[13px] text-fg-muted">{q.isLoading ? 'Loading…' : `${total.toLocaleString('en-IN')} transaction${total === 1 ? '' : 's'}`}</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setImportOpen(true)}>
            <Upload /> Import
          </Button>
          <Button size="sm" onClick={exportCsv} loading={exporting} disabled={!total}>
            <Download /> Export
          </Button>
          <Button size="sm" variant="primary" onClick={() => open()}>
            <Plus /> Add
          </Button>
        </div>
      </div>

      <Card className="p-3">
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-52 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-subtle" />
            <Input
              ref={searchRef}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search description, merchant, category, notes, amount…"
              className="pl-9"
              aria-label="Search transactions"
            />
          </div>
          <div className="w-full sm:w-56">
            <CategorySelect categories={categories} value={categoryId || null} onChange={(v) => set({ category: v })} noneLabel="All categories" allowNone includeArchived />
          </div>
          <Select className="w-auto" value={query.sort} onChange={(e) => set({ sort: e.target.value === 'date_desc' ? null : e.target.value })} aria-label="Sort">
            <option value="date_desc">Newest first</option>
            <option value="date_asc">Oldest first</option>
            <option value="amount_desc">Largest amount</option>
            <option value="amount_asc">Smallest amount</option>
          </Select>
          <Button variant={showFilters ? 'primary' : 'secondary'} onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
            <Filter /> Filters
          </Button>
        </div>
        {showFilters && (
          <div className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3 md:grid-cols-6">
            <Field label="From">
              <Input type="date" value={get('from')} onChange={(e) => set({ from: e.target.value || null })} />
            </Field>
            <Field label="To">
              <Input type="date" value={get('to')} onChange={(e) => set({ to: e.target.value || null })} />
            </Field>
            <Field label="Account">
              <AccountSelect accounts={accounts} value={get('account') || null} onChange={(v) => set({ account: v })} allowAll />
            </Field>
            <Field label="Type">
              <Select value={get('type')} onChange={(e) => set({ type: e.target.value || null })}>
                <option value="">All types</option>
                <option value="expense">Expenses</option>
                <option value="income">Income</option>
                <option value="transfer">Transfers</option>
                <option value="refund">Refunds</option>
                <option value="adjustment">Adjustments</option>
                <option value="expense,refund">Expenses & refunds</option>
              </Select>
            </Field>
            <Field label="Min ₹">
              <Input inputMode="decimal" value={get('min')} onChange={(e) => set({ min: e.target.value || null })} placeholder="0" />
            </Field>
            <Field label="Max ₹">
              <Input inputMode="decimal" value={get('max')} onChange={(e) => set({ max: e.target.value || null })} placeholder="Any" />
            </Field>
          </div>
        )}
        {activeFilters.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {activeFilters.map((f) => (
              <Badge key={f.key} tone="outline" className="py-1 pr-1">
                {f.label}
                <button onClick={() => clearFilter(f.key)} aria-label={`Remove ${f.label} filter`} className="rounded-full p-0.5 hover:bg-surface-2">
                  <X className="size-3" />
                </button>
              </Badge>
            ))}
            <button className="text-[12.5px] font-medium text-fg-muted hover:text-fg" onClick={() => setParams({}, { replace: true })}>
              Clear all
            </button>
          </div>
        )}
      </Card>

      {q.error ? (
        <ErrorState error={q.error as Error} onRetry={() => q.refetch()} />
      ) : q.isLoading ? (
        <Card className="space-y-2 p-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Search />}
            title={activeFilters.length || query.search ? 'No matching transactions' : 'No transactions yet'}
            description={activeFilters.length || query.search ? 'Try a different search or clear the filters.' : 'Add one now, or import your history from a CSV file.'}
            action={
              <div className="flex gap-2">
                <Button onClick={() => setImportOpen(true)}>
                  <Upload /> Import CSV
                </Button>
                <Button variant="primary" onClick={() => open()}>
                  <Plus /> Add transaction
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        <Card className={cn('px-2 py-2', q.isFetching && 'opacity-80')}>
          {grouped.map((g) => {
            const spent = g.items.reduce((a, t) => a + expenseContribution(t), 0);
            const inc = g.items.reduce((a, t) => a + incomeContribution(t), 0);
            return (
              <div key={g.date ?? 'all'}>
                {g.date && (
                  <div className="sticky top-14 z-[1] flex items-center justify-between bg-surface/95 px-2 pt-3 pb-1 text-[12px] font-semibold tracking-wide text-fg-subtle uppercase backdrop-blur">
                    <span>{formatDate(g.date)}</span>
                    <span className="num normal-case">
                      {spent !== 0 && <Money paise={-spent} />}
                      {inc > 0 && (
                        <>
                          {spent !== 0 && ' · '}
                          <Money paise={inc} signed className="text-positive" />
                        </>
                      )}
                    </span>
                  </div>
                )}
                {g.items.map((t) => (
                  <TransactionRow key={t.id} t={t} categories={categories} accounts={accounts} showDate={!g.date} />
                ))}
              </div>
            );
          })}
        </Card>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button size="sm" disabled={page === 0} onClick={() => set({ page: String(page - 1) })}>
            <ChevronLeft /> Previous
          </Button>
          <span className="text-[13px] text-fg-muted">
            Page {page + 1} of {pages}
          </span>
          <Button size="sm" disabled={page + 1 >= pages} onClick={() => set({ page: String(page + 1) })}>
            Next <ChevronRight />
          </Button>
        </div>
      )}

      <p className="hidden text-center text-[12px] text-fg-subtle lg:block">
        Shortcuts: <kbd className="rounded border border-border px-1">N</kbd> new transaction · <kbd className="rounded border border-border px-1">/</kbd> search
      </p>

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
    </div>
  );
}
