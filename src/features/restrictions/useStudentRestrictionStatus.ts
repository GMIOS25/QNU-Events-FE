import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchMyAppeals } from '../../api/appeals';
import { fetchMyNotifications } from '../../api/notifications';
import { useNow } from '../../lib/useNow';
import { deriveStudentRestrictionState } from './restrictionRules';
import { useRuntimeRestrictionState } from './restrictionStore';
import { useSafeAuth } from './safeAuth';
import type { DerivedRestrictionState } from './types';

export function useStudentRestrictionStatus(enabled = true): DerivedRestrictionState {
  const auth = useSafeAuth();
  const userId = auth?.user?.id;
  const shouldFetch = Boolean(enabled && auth?.user && auth?.token);
  const runtimeState = useRuntimeRestrictionState(enabled ? userId : null);
  const nowMs = useNow(60_000);

  const notificationsQuery = useQuery({
    queryKey: ['my-notifications', 'restrictions', userId],
    queryFn: async () => {
      try {
        const res = await fetchMyNotifications({ page: 0, size: 50 });
        return Array.isArray(res?.content) ? res.content : [];
      } catch {
        return [];
      }
    },
    enabled: shouldFetch,
    retry: false,
    staleTime: 30_000,
  });

  const appealsQuery = useQuery({
    queryKey: ['my-appeals', 'restrictions', userId],
    queryFn: async () => {
      try {
        const res = await fetchMyAppeals({ page: 0, size: 50 });
        return Array.isArray(res?.content) ? res.content : [];
      } catch {
        return [];
      }
    },
    enabled: shouldFetch,
    retry: false,
    staleTime: 30_000,
  });

  return useMemo(() => {
    if (!enabled || !userId) {
      return { kind: 'NONE' };
    }
    return deriveStudentRestrictionState({
      notifications: notificationsQuery.data ?? [],
      appeals: appealsQuery.data ?? [],
      runtimePenalty: runtimeState.penalty,
      clearedAtMs: runtimeState.clearedAtMs,
      nowMs,
    });
  }, [
    enabled,
    userId,
    notificationsQuery.data,
    appealsQuery.data,
    runtimeState.penalty,
    runtimeState.clearedAtMs,
    nowMs,
  ]);
}
