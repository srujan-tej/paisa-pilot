import { useQuery } from '@tanstack/react-query';
import { useData } from '@/contexts/DataContext';
import { DEFAULT_TZ } from '@/lib/finance/dates';

/** The user's timezone (Asia/Kolkata until the profile loads). */
export function useProfileTz(): string {
  const { repo, scope } = useData();
  const q = useQuery({ queryKey: ['pp', scope, 'profile'], queryFn: () => repo!.getProfile(), enabled: !!repo, staleTime: 60_000 });
  return q.data?.timezone || DEFAULT_TZ;
}
