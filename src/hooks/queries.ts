/** TanStack Query hooks over the active repository. All keys start with 'pp' + mode. */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { DateRange, ISODate, NotificationPreferences, Profile, TransactionDraft, UUID } from '@/types/domain';
import type { AccountDraft, BudgetDraft, CategoryDraft, RecurringDraft, TransactionQuery } from '@/services/repository';
import { ConflictError } from '@/services/repository';
import { useData, useRepo } from '@/contexts/DataContext';
import { addMonths, startOfMonth, endOfMonth } from '@/lib/finance/dates';

const useKey = () => {
  const { scope } = useData();
  return (...parts: unknown[]) => ['pp', scope, ...parts];
};

export function useProfile() {
  const repo = useRepo();
  const k = useKey();
  return useQuery({ queryKey: k('profile'), queryFn: () => repo.getProfile(), staleTime: 60_000 });
}
export function useAccounts() {
  const repo = useRepo();
  const k = useKey();
  return useQuery({ queryKey: k('accounts'), queryFn: () => repo.listAccounts() });
}
export function useBalances() {
  const repo = useRepo();
  const k = useKey();
  return useQuery({ queryKey: k('balances'), queryFn: () => repo.getBalances() });
}
export function useCategories() {
  const repo = useRepo();
  const k = useKey();
  return useQuery({ queryKey: k('categories'), queryFn: () => repo.listCategories(), staleTime: 60_000 });
}
export function useTransactionsInRange(range: DateRange, enabled = true) {
  const repo = useRepo();
  const k = useKey();
  return useQuery({
    queryKey: k('transactions', 'range', range.from, range.to),
    queryFn: () => repo.listTransactionsInRange(range),
    placeholderData: keepPreviousData,
    enabled,
  });
}
/** Transactions for analysis around a month: 6 months of history up to max(month end, today). */
export function useAnalyticsWindow(month: ISODate, today: ISODate, monthsBack = 6) {
  const from = addMonths(startOfMonth(month), -monthsBack);
  const end = endOfMonth(month);
  const to = today > end ? today : end;
  return useTransactionsInRange({ from, to });
}
export function useTransactionQuery(q: TransactionQuery) {
  const repo = useRepo();
  const k = useKey();
  return useQuery({ queryKey: k('transactions', 'query', q), queryFn: () => repo.queryTransactions(q), placeholderData: keepPreviousData });
}
export function useBudgets() {
  const repo = useRepo();
  const k = useKey();
  return useQuery({ queryKey: k('budgets'), queryFn: () => repo.listBudgets() });
}
export function useRecurring() {
  const repo = useRepo();
  const k = useKey();
  return useQuery({ queryKey: k('recurring'), queryFn: () => repo.listRecurring() });
}
export function useNotificationPrefs() {
  const repo = useRepo();
  const k = useKey();
  return useQuery({ queryKey: k('prefs'), queryFn: () => repo.getNotificationPrefs(), staleTime: 60_000 });
}
export function useNotifications() {
  const repo = useRepo();
  const k = useKey();
  return useQuery({ queryKey: k('notifications'), queryFn: () => repo.listNotifications(100), refetchInterval: 60_000 });
}
export function useAlertEvents() {
  const repo = useRepo();
  const k = useKey();
  return useQuery({ queryKey: k('alert-events'), queryFn: () => repo.listAlertEvents() });
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

function useInvalidate() {
  const qc = useQueryClient();
  const { scope } = useData();
  return (...groups: string[]) => Promise.all(groups.map((g) => qc.invalidateQueries({ queryKey: ['pp', scope, g] })));
}

const onError = (e: unknown) => {
  if (e instanceof ConflictError) toast.error(e.message, { duration: 8000 });
  else toast.error((e as Error).message || 'Something went wrong');
};

export function useSaveTransaction() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async ({ draft, expectedVersion }: { draft: TransactionDraft; expectedVersion?: number }) =>
      expectedVersion === undefined ? repo.createTransaction(draft) : repo.updateTransaction(draft, expectedVersion),
    onSuccess: () => inv('transactions', 'balances', 'notifications', 'alert-events'),
    onError,
  });
}
export function useDeleteTransaction() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (id: UUID) => repo.deleteTransaction(id), onSuccess: () => inv('transactions', 'balances'), onError });
}
export function useBulkCreateTransactions() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({
    mutationFn: (ts: TransactionDraft[]) => repo.bulkCreateTransactions(ts),
    onSuccess: () => inv('transactions', 'balances', 'notifications', 'alert-events'),
    onError,
  });
}
export function useSaveAccount() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (a: AccountDraft) => repo.saveAccount(a), onSuccess: () => inv('accounts', 'balances'), onError });
}
export function useDeleteAccount() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (id: UUID) => repo.deleteAccount(id), onSuccess: () => inv('accounts', 'balances', 'recurring', 'profile'), onError });
}
export function useSaveCategory() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (c: CategoryDraft) => repo.saveCategory(c), onSuccess: () => inv('categories'), onError });
}
export function useDeleteCategory() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (id: UUID) => repo.deleteCategory(id), onSuccess: () => inv('categories'), onError });
}
export function useReorderCategories() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (u: { id: UUID; sort_order: number }[]) => repo.reorderCategories(u), onSuccess: () => inv('categories'), onError });
}
export function useSeedCategories() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (groups: string[] | null) => repo.seedStarterCategories(groups), onSuccess: () => inv('categories'), onError });
}
export function useSaveBudget() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (b: BudgetDraft) => repo.saveBudget(b), onSuccess: () => inv('budgets', 'notifications', 'alert-events'), onError });
}
export function useSaveBudgets() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (bs: BudgetDraft[]) => repo.saveBudgets(bs), onSuccess: () => inv('budgets', 'notifications', 'alert-events'), onError });
}
export function useDeleteBudget() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (id: UUID) => repo.deleteBudget(id), onSuccess: () => inv('budgets', 'alert-events'), onError });
}
export function useSaveRecurring() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (r: RecurringDraft) => repo.saveRecurring(r), onSuccess: () => inv('recurring'), onError });
}
export function useDeleteRecurring() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (id: UUID) => repo.deleteRecurring(id), onSuccess: () => inv('recurring', 'transactions'), onError });
}
export function usePostRecurring() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({
    mutationFn: ({ id, due, skip }: { id: UUID; due: ISODate; skip?: boolean }) => repo.postRecurring(id, due, skip),
    onSuccess: () => inv('recurring', 'transactions', 'balances', 'notifications', 'alert-events'),
    onError,
  });
}
export function useUpdateProfile() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (p: Partial<Profile>) => repo.updateProfile(p), onSuccess: () => inv('profile'), onError });
}
export function useUpdatePrefs() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (p: Partial<NotificationPreferences>) => repo.updateNotificationPrefs(p), onSuccess: () => inv('prefs'), onError });
}
export function useMarkNotificationsRead() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (ids: UUID[] | 'all') => repo.markNotificationsRead(ids), onSuccess: () => inv('notifications'), onError });
}
export function useDeleteNotification() {
  const repo = useRepo();
  const inv = useInvalidate();
  return useMutation({ mutationFn: (id: UUID) => repo.deleteNotification(id), onSuccess: () => inv('notifications'), onError });
}
