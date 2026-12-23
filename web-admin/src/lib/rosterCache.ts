/**
 * One cached copy of the roster and of each month's payments, shared by the dashboard, Attendance,
 * Subscriptions and exports, so a screen change does not download them again.
 */
import { fetchAllStudents, fetchMonthSubscriptions } from './firestoreApi';

export const SHARED_STALE_MS = 10 * 60 * 1000;
const SHARED_GC_MS = 30 * 60 * 1000;

export const rosterQuery = (teacherId: string, cryptoKey: CryptoKey | null) => ({
  queryKey: ['ws-students-all', teacherId, Boolean(cryptoKey)],
  queryFn: () => fetchAllStudents(teacherId, cryptoKey),
  staleTime: SHARED_STALE_MS,
  gcTime: SHARED_GC_MS,
});

export const monthSubsQuery = (teacherId: string, monthKey: string) => ({
  queryKey: ['ws-subs', teacherId, monthKey],
  queryFn: () => fetchMonthSubscriptions(teacherId, monthKey),
  staleTime: SHARED_STALE_MS,
  gcTime: SHARED_GC_MS,
});
