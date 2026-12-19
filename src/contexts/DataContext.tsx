/**
 * Chooses the active repository (local demo vs Supabase) and wires cloud-only behaviour:
 * realtime cross-device refresh and the offline queue flush.
 */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Repository } from '@/services/repository';
import { DemoRepository, resetDemoData } from '@/services/demoRepository';
import { SupabaseRepository } from '@/services/supabaseRepository';
import { getSupabase } from '@/services/supabaseClient';
import { offlineQueue } from '@/services/offlineQueue';
import { syncStore } from '@/services/syncStatus';
import { useAuth } from './AuthContext';

const DEMO_KEY = 'pp-mode';

interface DataCtx {
  repo: Repository | null;
  mode: 'demo' | 'cloud' | null;
  /** Cache scope: query keys are ['pp', scope, ...] so data never leaks between modes or users */
  scope: string;
  enterDemo: () => void;
  exitDemo: () => void;
  resetDemo: () => void;
  syncNow: () => Promise<void>;
}

const Ctx = createContext<DataCtx | null>(null);

export function DataProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [demo, setDemo] = useState(() => {
    if (import.meta.env.VITE_DEMO_ONLY === '1') return true;
    try {
      return localStorage.getItem(DEMO_KEY) === 'demo';
    } catch {
      return false;
    }
  });
  const [demoNonce, setDemoNonce] = useState(0);

  const repo = useMemo<Repository | null>(() => {
    if (demo) return new DemoRepository();
    if (user) return new SupabaseRepository(getSupabase(), user.id);
    return null;
    // demoNonce forces a fresh demo repository after reset
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, user?.id, demoNonce]);

  const scope = demo ? `demo-${demoNonce}` : user ? `cloud-${user.id}` : 'none';
  // Drop the previous scope's cache when switching modes or users
  useEffect(() => () => qc.removeQueries({ queryKey: ['pp', scope] }), [scope, qc]);

  // Cloud: realtime refresh + offline queue
  useEffect(() => {
    if (!(repo instanceof SupabaseRepository) || !user) return;
    const sb = getSupabase();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const invalidate = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => qc.invalidateQueries({ queryKey: ['pp'] }), 400);
    };
    const channel = sb
      .channel(`pp-sync-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions', filter: `user_id=eq.${user.id}` }, invalidate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, invalidate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'budgets', filter: `user_id=eq.${user.id}` }, invalidate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'accounts', filter: `user_id=eq.${user.id}` }, invalidate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories', filter: `user_id=eq.${user.id}` }, invalidate)
      .subscribe();

    const flush = async () => {
      if (!navigator.onLine) {
        syncStore.set({ phase: 'offline', pending: await offlineQueue.count(user.id) });
        return;
      }
      try {
        const r = await repo.flushQueue();
        if (r.synced) {
          toast.success(`Synced ${r.synced} offline transaction${r.synced > 1 ? 's' : ''}`);
          qc.invalidateQueries({ queryKey: ['pp'] });
        }
      } catch (e) {
        syncStore.set({ phase: 'error', lastError: (e as Error).message });
      }
    };
    const onOffline = () => syncStore.set({ phase: 'offline' });
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        flush();
        qc.invalidateQueries({ queryKey: ['pp'] });
      }
    };
    flush();
    window.addEventListener('online', flush);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onFocus);
    const interval = setInterval(flush, 60_000);
    return () => {
      sb.removeChannel(channel);
      window.removeEventListener('online', flush);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onFocus);
      clearInterval(interval);
      if (timer) clearTimeout(timer);
    };
  }, [repo, user, qc]);

  // Demo: reflect browser connectivity only
  useEffect(() => {
    if (!(repo instanceof DemoRepository)) return;
    const on = () => syncStore.set({ phase: 'synced', pending: 0 });
    const off = () => syncStore.set({ phase: 'offline' });
    on();
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, [repo]);

  const value: DataCtx = {
    repo,
    mode: repo?.mode ?? null,
    scope,
    enterDemo() {
      try {
        localStorage.setItem(DEMO_KEY, 'demo');
      } catch {
        /* storage unavailable: demo still works for this session */
      }
      setDemo(true);
    },
    exitDemo() {
      try {
        localStorage.removeItem(DEMO_KEY);
      } catch {
        /* ignore */
      }
      setDemo(false);
    },
    resetDemo() {
      resetDemoData();
      setDemoNonce((n) => n + 1);
    },
    async syncNow() {
      if (repo instanceof SupabaseRepository) {
        await repo.flushQueue();
        await qc.invalidateQueries({ queryKey: ['pp'] });
      }
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useData() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useData outside DataProvider');
  return c;
}

export function useRepo(): Repository {
  const { repo } = useData();
  if (!repo) throw new Error('No active data source');
  return repo;
}
