/**
 * Who the signed-in user is for HR purposes (phase166 my_hr_context):
 * their employee record, whether they approve anyone, HR or not, and how many
 * leave requests wait for them. Shared by the menu badge and the leave page.
 */
import { useQuery } from '@tanstack/react-query';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import type { HrContext } from '@/data/adapter';

export function useHrContext() {
  const { company_id, user_id } = useAuthStore();
  return useQuery<HrContext | null>({
    queryKey: ['hr-context', company_id, user_id],
    // Before phase166 is on the database the function does not exist: no leave menu, no error.
    queryFn: async () => { try { return await getAdapter().leave.context(); } catch { return null; } },
    enabled: !!company_id && !!user_id,
    staleTime: 60_000,
  });
}
