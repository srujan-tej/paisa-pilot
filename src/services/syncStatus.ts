/** Tiny observable store for connectivity / sync state, shared by the UI and the repository. */
export type SyncPhase = 'synced' | 'offline' | 'syncing' | 'error';

export interface SyncState {
  phase: SyncPhase;
  pending: number;
  lastError: string | null;
  lastSyncedAt: string | null;
}

let state: SyncState = {
  phase: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced',
  pending: 0,
  lastError: null,
  lastSyncedAt: null,
};
const listeners = new Set<() => void>();

export const syncStore = {
  get: () => state,
  set(patch: Partial<SyncState>) {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(msg);
}
