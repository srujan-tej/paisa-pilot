import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Transaction } from '@/types/domain';
import { Dialog } from '@/components/ui/overlays';
import { TransactionForm, type TransactionFormProps } from '@/components/transactions/TransactionForm';

interface OpenArgs {
  mode?: 'new' | 'edit' | 'duplicate';
  transaction?: Transaction | null;
  defaults?: TransactionFormProps['defaults'];
}

interface QuickAddCtx {
  open: (args?: OpenArgs) => void;
}

const Ctx = createContext<QuickAddCtx | null>(null);

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
}

export function QuickAddProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(OpenArgs & { key: number }) | null>(null);
  const open = useCallback((args: OpenArgs = {}) => setState({ mode: 'new', ...args, key: Date.now() }), []);

  // PWA shortcut / deep link: ?add=1 opens the form
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('add') === '1') {
      url.searchParams.delete('add');
      window.history.replaceState(null, '', url.toString());
      open();
    }
  }, [open]);

  // Keyboard shortcut: N = new transaction
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [open]);

  const title = state?.mode === 'edit' ? 'Edit transaction' : state?.mode === 'duplicate' ? 'Duplicate transaction' : 'Add transaction';
  return (
    <Ctx.Provider value={{ open }}>
      {children}
      <Dialog open={!!state} onOpenChange={(o) => !o && setState(null)} title={title}>
        {state && <TransactionForm key={state.key} mode={state.mode ?? 'new'} initial={state.transaction} defaults={state.defaults} onDone={() => setState(null)} />}
      </Dialog>
    </Ctx.Provider>
  );
}

export function useQuickAdd() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useQuickAdd outside QuickAddProvider');
  return c;
}
