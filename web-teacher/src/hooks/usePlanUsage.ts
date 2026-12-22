import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { fetchPlanUsage, planUsageFromWorkspace, type PlanUsage } from '../lib/firestoreApi';
import type { TeacherWorkspace } from '../types/models';

const KEY = 'ws-plan-usage';

/**
 * Live info about the teacher's workspace: centre branding, workspace code and the suspended flag.
 * (The name is historical: there are no plans or limits any more.)
 */
export function usePlanUsage(teacherId: string, isAssistant = false) {
  const qc = useQueryClient();

  const queryResult = useQuery({
    queryKey: [KEY, teacherId, isAssistant],
    queryFn: () => fetchPlanUsage(teacherId),
    staleTime: 60 * 1000,
  });

  // Real-time workspace listener so a suspension or branding change shows up immediately (0 extra reads)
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
        qc.setQueryData<PlanUsage>([KEY, teacherId, isAssistant], planUsageFromWorkspace(ws));
      },
      () => undefined
    );
    return () => unsub();
  }, [teacherId, isAssistant, qc]);

  return {
    usage: queryResult.data ?? null,
    isLoading: queryResult.isLoading,
    invalidate: () => qc.invalidateQueries({ queryKey: [KEY] }),
  };
}
