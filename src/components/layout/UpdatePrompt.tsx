import { useEffect } from 'react';
import { toast } from 'sonner';
import { registerSW } from 'virtual:pwa-register';

/** Registers the service worker and offers a reload when a new version is available. */
export function UpdatePrompt() {
  useEffect(() => {
    if (!('serviceWorker' in navigator) || import.meta.env.DEV || import.meta.env.VITE_DEMO_ONLY === '1') return;
    const update = registerSW({
      onNeedRefresh() {
        toast('A new version of Sailors Mtracker is available', {
          duration: Infinity,
          action: { label: 'Reload', onClick: () => update(true) },
        });
      },
      onOfflineReady() {
        toast.success('Sailors Mtracker is ready to work offline');
      },
    });
  }, []);
  return null;
}
