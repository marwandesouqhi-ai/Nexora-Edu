import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  fetchPlanUsage,
  BASIC_FEATURES,
  planUsageFromWorkspace,
  STARTER_LIMITS,
  type PlanUsage,
} from '../lib/firestoreApi';
import type { TeacherWorkspace } from '../types/models';

const KEY = 'ws-plan-usage';

const FALLBACK: PlanUsage = {
  planId: 'starter',
  planName: 'Starter (مجانية)',
  maxStudents: STARTER_LIMITS.maxStudents,
  maxAssistants: STARTER_LIMITS.maxAssistants,
  features: BASIC_FEATURES,
  customFeatureOverrides: {},
  branding: null,
  workspaceCode: null,
  subscriptionStatus: 'active_free',
  expiresAt: null,
  students: 0,
  assistants: 0,
};

/** Plan limits, dynamic feature flags & live usage for a workspace. */
export function usePlanUsage(
  teacherId: string,
  isAssistant = false,
  opts?: { onPlanActivated?: (planName: string) => void }
) {
  const qc = useQueryClient();
  const cbRef = useRef(opts?.onPlanActivated);
  useEffect(() => {
    cbRef.current = opts?.onPlanActivated;
  });

  const queryResult = useQuery({
    queryKey: [KEY, teacherId, isAssistant],
    queryFn: () => fetchPlanUsage(teacherId, isAssistant),
    staleTime: 60 * 1000,
  });

  // Real-time workspace subscription listener so Super Admin approvals unlock features immediately (0 extra reads)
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
      (snap) => {
        if (isFirst) {
          isFirst = false;
          return;
        }
        if (snap.empty) {
          void qc.invalidateQueries({ queryKey: [KEY, teacherId, isAssistant] });
          return;
        }
        const ws = snap.docs[0].data() as Partial<TeacherWorkspace>;
        const prev = qc.getQueryData<PlanUsage>([KEY, teacherId, isAssistant]);
        const next = planUsageFromWorkspace(ws, {
          students: typeof ws.studentsCount === 'number' ? ws.studentsCount : prev?.students ?? 0,
          assistants: isAssistant
            ? null
            : typeof ws.assistantsCount === 'number'
            ? ws.assistantsCount
            : prev?.assistants ?? 0,
        });
        qc.setQueryData([KEY, teacherId, isAssistant], next);

        const upgraded =
          prev &&
          ((prev.planId === 'starter' && next.planId !== 'starter') ||
            (prev.subscriptionStatus === 'expired' && next.subscriptionStatus === 'active') ||
            (prev.planId !== next.planId && next.subscriptionStatus === 'active'));
        if (upgraded) {
          void qc.invalidateQueries({ queryKey: ['my-plan-requests', teacherId] });
          cbRef.current?.(next.planName);
        }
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
    isLoading: queryResult.isLoading,
    fresh,
    invalidate: () => qc.invalidateQueries({ queryKey: [KEY] }),
  };
}

export const isAtLimit = (used: number | null, max: number) =>
  used !== null && Number.isFinite(max) && used >= max;
