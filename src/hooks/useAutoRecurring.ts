/**
 * For schedules with auto-record explicitly enabled, record due occurrences when the app opens.
 * The database (or demo store) guarantees each occurrence is created at most once.
 */
import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useData } from '@/contexts/DataContext';
import { useRecurring } from './queries';
import { dueOccurrences } from '@/lib/finance/recurring';
import { todayInTz } from '@/lib/finance/dates';
import { useProfileTz } from './useProfileTz';

export function useAutoRecurring() {
  const { repo, scope: mode } = useData();
  const rec = useRecurring();
  const qc = useQueryClient();
  const tz = useProfileTz();
  const ran = useRef<string | null>(null);

  useEffect(() => {
    if (!repo || !rec.data || !navigator.onLine) return;
    const today = todayInTz(tz);
    const key = `${mode}-${today}-${rec.dataUpdatedAt}`;
    if (ran.current === key) return;
    ran.current = key;
    const work = rec.data.filter((r) => r.auto_create && r.is_active).flatMap((r) => dueOccurrences(r, today, 12).map((d) => ({ r, d })));
    if (!work.length) return;
    (async () => {
      let created = 0;
      for (const { r, d } of work) {
        try {
          if (await repo.postRecurring(r.id, d)) created++;
        } catch {
          break; // stop on the first failure; next app open will retry
        }
      }
      if (created) toast.success(`Auto-recorded ${created} recurring transaction${created > 1 ? 's' : ''}`);
      qc.invalidateQueries({ queryKey: ['pp', mode] });
    })();
  }, [repo, rec.data, rec.dataUpdatedAt, mode, qc, tz]);
}
