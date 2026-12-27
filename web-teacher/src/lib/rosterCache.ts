/**
 * One cached copy of the roster and of each month's payments, shared by the dashboard, Attendance,
 * Subscriptions, exports and the daily digest, so a screen change does not download them again.
 * After a write the cached copy is patched in place instead of being fetched again.
 * Changes made on another device show up after at most SHARED_STALE_MS (or on a page reload).
 */
import type { QueryClient } from '@tanstack/react-query';
import { fetchAllStudents, fetchMonthSubscriptions } from './firestoreApi';
import { fetchAttendanceRoster } from './workspaceApi';
import type { Student, Subscription } from '../types/models';

export const SHARED_STALE_MS = 10 * 60 * 1000;
const SHARED_GC_MS = 30 * 60 * 1000;

/** The students that have arrived while the roster is still loading. For showing and marking one by one, never for a whole-group action. */
export const rosterPartKey = (teacherId: string) => ['ws-students-part', teacherId];

/** `namesOnly`: an assistant whose only job is attendance gets names, groups and cards from the server. */
export const rosterQuery = (teacherId: string, cryptoKey: CryptoKey | null, namesOnly = false) => ({
  queryKey: ['ws-students-all', teacherId, namesOnly ? 'names' : Boolean(cryptoKey)],
  queryFn: ({ client }: { client: QueryClient }) =>
    namesOnly ? fetchAttendanceRoster() : fetchAllStudents(teacherId, cryptoKey, (soFar) => client.setQueryData(rosterPartKey(teacherId), soFar)),
  staleTime: SHARED_STALE_MS,
  gcTime: SHARED_GC_MS,
});

export const monthSubsQuery = (teacherId: string, monthKey: string) => ({
  queryKey: ['ws-subs', teacherId, monthKey],
  queryFn: () => fetchMonthSubscriptions(teacherId, monthKey),
  staleTime: SHARED_STALE_MS,
  gcTime: SHARED_GC_MS,
});

/** Edits every cached list under `queryKey` without making it look freshly downloaded. */
function patchLists<T>(qc: QueryClient, queryKey: unknown[], change: (list: T[]) => T[]): void {
  for (const q of qc.getQueryCache().findAll({ queryKey })) {
    const list = q.state.data as T[] | undefined;
    if (list) qc.setQueryData(q.queryKey, change(list), { updatedAt: q.state.dataUpdatedAt });
  }
}

/** Keeps Firestore's `orderBy('fullName')` order. */
const byName = (a: Student, b: Student) => (a.fullName < b.fullName ? -1 : a.fullName > b.fullName ? 1 : 0);

export function upsertRosterStudent(qc: QueryClient, teacherId: string, student: Student): void {
  patchLists<Student>(qc, ['ws-students-all', teacherId], (list) =>
    [...list.filter((s) => s.id !== student.id), student].sort(byName)
  );
}

export function removeRosterStudent(qc: QueryClient, teacherId: string, studentId: string): void {
  patchLists<Student>(qc, ['ws-students-all', teacherId], (list) => list.filter((s) => s.id !== studentId));
}

/** Replaces one student's charges of a month in the cached copy. */
export function replaceStudentSubs(qc: QueryClient, teacherId: string, monthKey: string, studentId: string, subs: Subscription[]): void {
  patchLists<Subscription>(qc, ['ws-subs', teacherId, monthKey], (list) => [...list.filter((s) => s.studentId !== studentId), ...subs]);
}

export function upsertMonthSub(qc: QueryClient, teacherId: string, monthKey: string, sub: Subscription): void {
  patchLists<Subscription>(qc, ['ws-subs', teacherId, monthKey], (list) => [
    ...list.filter((s) => s.id !== sub.id),
    sub,
  ]);
}
