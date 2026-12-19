import { useSyncExternalStore } from 'react';
import { CloudOff, CloudCheck, RefreshCw, TriangleAlert, HardDrive } from 'lucide-react';
import * as Popover from '@radix-ui/react-popover';
import { syncStore } from '@/services/syncStatus';
import { useData } from '@/contexts/DataContext';
import { Button } from '@/components/ui/primitives';
import { cn } from '@/utils/cn';

export function useSyncState() {
  return useSyncExternalStore(syncStore.subscribe, syncStore.get, syncStore.get);
}

export function SyncIndicator({ compact }: { compact?: boolean }) {
  const s = useSyncState();
  const { mode, syncNow } = useData();
  const cfg =
    mode === 'demo'
      ? { icon: HardDrive, label: s.phase === 'offline' ? 'Demo · offline' : 'Demo · local only', cls: 'text-fg-muted' }
      : s.phase === 'offline'
        ? { icon: CloudOff, label: s.pending ? `Offline · ${s.pending} to sync` : 'Offline', cls: 'text-warning' }
        : s.phase === 'syncing'
          ? { icon: RefreshCw, label: 'Syncing…', cls: 'text-info [&_svg]:animate-spin' }
          : s.phase === 'error'
            ? { icon: TriangleAlert, label: 'Unable to sync', cls: 'text-danger' }
            : { icon: CloudCheck, label: 'Synced', cls: 'text-positive' };
  const Icon = cfg.icon;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button className={cn('flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12.5px] font-medium hover:bg-surface-2', cfg.cls)} aria-label={`Sync status: ${cfg.label}`}>
          <Icon className="size-4" />
          {!compact && <span className="hidden sm:inline">{cfg.label}</span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content sideOffset={6} align="end" className="z-50 w-72 rounded-2xl border border-border bg-surface p-4 text-[13px] shadow-pop">
          <p className="font-semibold">{cfg.label}</p>
          {mode === 'demo' ? (
            <p className="mt-1 text-fg-muted">Demo data is stored only in this browser and is never uploaded.</p>
          ) : (
            <>
              <p className="mt-1 text-fg-muted">
                {s.phase === 'offline'
                  ? 'New transactions are saved on this device and will upload automatically when you are back online. Editing existing records needs a connection.'
                  : s.phase === 'error'
                    ? s.lastError
                    : 'All changes are saved to your cloud account and shared across your devices.'}
              </p>
              {s.lastSyncedAt && <p className="mt-2 text-fg-subtle">Last synced {new Date(s.lastSyncedAt).toLocaleTimeString('en-IN')}</p>}
              <Button size="sm" className="mt-3" onClick={() => syncNow()}>
                <RefreshCw /> Sync now
              </Button>
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
