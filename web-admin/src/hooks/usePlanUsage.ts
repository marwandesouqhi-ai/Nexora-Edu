import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  fetchPlanUsage,
  STARTER_FEATURES,
  STARTER_LIMITS,
  type PlanUsage,
} from '../lib/firestoreApi';

const KEY = 'ws-plan-usage';

const FALLBACK: PlanUsage = {
  planId: 'starter',
  planName: 'Starter (مجانية)',
  maxStudents: STARTER_LIMITS.maxStudents,
  maxAssistants: STARTER_LIMITS.maxAssistants,
  features: STARTER_FEATURES,
  customFeatureOverrides: {},
  subscriptionStatus: 'active_free',
  expiresAt: null,
  students: 0,
  assistants: 0,
};

/** Plan limits, dynamic feature flags & live usage for a workspace. */
export function usePlanUsage(teacherId: string, isAssistant = false) {
  const qc = useQueryClient();
  const queryResult = useQuery({
    queryKey: [KEY, teacherId, isAssistant],
    queryFn: () => fetchPlanUsage(teacherId, isAssistant),
    staleTime: 60 * 1000,
  });

  // Real-time workspace subscription listener so Super Admin upgrades take effect immediately
  useEffect(() => {
    if (!teacherId) return;
    const q = query(
      collection(db, 'teacher_workspaces'),
      where('ownerUid', '==', teacherId),
      limit(1)
    );
    let isFirst = true;
    const unsub = onSnapshot(
      q,
      () => {
        if (isFirst) {
          isFirst = false;
          return;
        }
        qc.invalidateQueries({ queryKey: [KEY, teacherId, isAssistant] });
      },
      () => undefined
    );
    return () => unsub();
  }, [teacherId, isAssistant, qc]);

  /** Always hits the server; use right before a write. Fails open if the read itself fails. */
  const fresh = async (): Promise<PlanUsage> => {
    try {
      return await qc.fetchQuery({
        queryKey: [KEY, teacherId, isAssistant],
        queryFn: () => fetchPlanUsage(teacherId, isAssistant),
        staleTime: 0,
      });
    } catch {
      return queryResult.data ?? FALLBACK;
    }
  };

  return {
    usage: queryResult.data ?? null,
    fresh,
    invalidate: () => qc.invalidateQueries({ queryKey: [KEY] }),
  };
}

export const isAtLimit = (used: number | null, max: number) =>
  used !== null && Number.isFinite(max) && used >= max;
