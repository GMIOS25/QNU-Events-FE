import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchMyRestrictions } from '../../api/restrictions';
import { deriveStudentRestrictionState } from './restrictionRules';
import { useSafeAuth } from './safeAuth';
import type { DerivedRestrictionState } from './types';

export const MY_RESTRICTIONS_QUERY_KEY = ['my-restrictions'] as const;

export function useStudentRestrictionStatus(enabled = true): DerivedRestrictionState {
  const auth = useSafeAuth();
  const userId = auth?.user?.id;
  const isStudent = Boolean(auth?.user?.roles?.includes('STUDENT'));
  const shouldFetch = Boolean(enabled && auth?.user && auth?.token && isStudent);

  const restrictionsQuery = useQuery({
    queryKey: [...MY_RESTRICTIONS_QUERY_KEY, userId],
    queryFn: async () => {
      try {
        const data = await fetchMyRestrictions();
        return Array.isArray(data) ? data : [];
      } catch {
        return [];
      }
    },
    enabled: shouldFetch,
    retry: false,
    staleTime: 30_000,
  });

  return useMemo(() => {
    if (!shouldFetch) {
      return { kind: 'NONE' };
    }
    return deriveStudentRestrictionState(restrictionsQuery.data ?? []);
  }, [shouldFetch, restrictionsQuery.data]);
}
