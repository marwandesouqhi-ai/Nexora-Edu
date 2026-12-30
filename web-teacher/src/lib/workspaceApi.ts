import { httpsCallable } from 'firebase/functions';
import { collection, doc, getDoc, getDocs, limit, orderBy, query, startAfter, where, type QueryDocumentSnapshot } from 'firebase/firestore';
import { db, functions } from './firebase';
import { cardIdFor } from './studentCard';
import { withGroups } from './groups';
import { fetchSchedules } from './firestoreApi';
import { addDays, type SessionChange } from './sessions';
import { trackWorkspaceReads } from './telemetryTracker';
import type { PaymentMethod, Student } from '../types/models';
import { todayDateKey, type ParsedFaslyQr } from './utils';

/** Stopping students, single classes, the day's collection, the activity log and card lookup. */
async function run<T>(name: string, data: Record<string, unknown>): Promise<T> {
  return (await httpsCallable<Record<string, unknown>, T>(functions, name)(data)).data;
}

/** Stops a student with this teacher only, or brings them back. Nothing is deleted (functions/enrollment.js). */
export const setStudentStatus = (studentId: string, active: boolean) =>
  run<{ changed: boolean; status: Student['status'] }>('setStudentStatus', { studentId, active });

// ---------- one class ----------
export const cancelSession = (teacherId: string, scheduleId: string, dateKey: string, note: string) =>
  run<{ id: string }>('cancelSession', { teacherId, scheduleId, dateKey, note });
export const addExtraSession = (teacherId: string, s: { groupName: string; dateKey: string; startTime: string; endTime: string | null; location: string; note: string }) =>
  run<{ id: string }>('addExtraSession', { teacherId, ...s });
export const undoSessionChange = (id: string) => run<{ ok: boolean }>('undoSessionChange', { id });

export async function fetchSessionChanges(teacherId: string, from: string): Promise<SessionChange[]> {
  const snap = await getDocs(
    query(collection(db, 'session_changes'), where('teacherId', '==', teacherId), where('dateKey', '>=', from), orderBy('dateKey'), limit(100))
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<SessionChange, 'id'>), id: d.id }));
}

// ---------- the day's collection ----------
export interface DayPayment {
  id: string;
  studentId: string;
  studentName: string;
  groupName: string;
  monthKey: string;
  amount: number;
  method: PaymentMethod;
  receiptNumber: string;
}
/** Payments received on one day. Equality filters only, so no extra index. */
export async function fetchDayPayments(teacherId: string, dateKey: string): Promise<DayPayment[]> {
  const snap = await getDocs(
    query(
      collection(db, 'tuition_payments'),
      where('teacherId', '==', teacherId),
      where('paidDate', '==', dateKey),
      where('status', '==', 'ACTIVE'),
      limit(500)
    )
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs
    .map((d) => ({ ...(d.data() as Omit<DayPayment, 'id'>), id: d.id }))
    .sort((a, b) => b.receiptNumber.localeCompare(a.receiptNumber));
}

// ---------- activity log ----------
export interface ActivityEntry {
  id: string;
  type: string;
  studentId: string | null;
  studentName: string | null;
  details: string;
  actorUid: string | null;
  actorRole: string | null;
  at: Date | null;
}
export async function fetchActivity(teacherId: string, after: QueryDocumentSnapshot | null) {
  const size = 30;
  const snap = await getDocs(
    query(
      collection(db, 'activity_log'),
      where('teacherId', '==', teacherId),
      orderBy('createdAt', 'desc'),
      ...(after ? [startAfter(after)] : []),
      limit(size)
    )
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return {
    items: snap.docs.map((d): ActivityEntry => {
      const { createdAt, ...rest } = d.data();
      return { ...(rest as Omit<ActivityEntry, 'id' | 'at'>), id: d.id, at: createdAt?.toDate?.() ?? null };
    }),
    last: snap.size === size ? snap.docs[snap.size - 1] : null,
  };
}

// ---------- the list for an assistant who only takes attendance ----------
/** Names, groups and card numbers only; the rules keep the full records closed to them (functions/attendanceRoster.js). */
export async function fetchAttendanceRoster(card?: { cardId: string | null; studentUid?: string | null; studentId?: string | null }): Promise<Student[]> {
  const { students } = await run<{ students: Student[] }>('attendanceRoster', card ? { card } : {});
  return Promise.all(
    students.map(async (s) => ({ ...(await withGroups(s)), id: s.id, teacherName: '', currency: '', joinCode: '', monthlyFee: 0, namesOnly: true }) as Student)
  );
}

// ---------- cards ----------
export type CardLookup = { student: Student } | { problem: 'NOT_FOUND' | 'AMBIGUOUS' };

/** The one student of this teacher a card belongs to. The loaded list answers first, so most scans read nothing. */
export async function findByCard(teacherId: string, card: ParsedFaslyQr, loaded: Student[], namesOnly = false): Promise<CardLookup> {
  const cardId = card.cardId ?? (card.studentId ? await cardIdFor(card.studentId) : null);
  const pick = (list: Student[]): CardLookup | null => {
    if (!list.length) return null;
    const live = list.filter((s) => s.status !== 'INACTIVE');
    const best = live.length ? live : list;
    return best.length > 1 ? { problem: 'AMBIGUOUS' } : { student: best[0] };
  };
  const typedCode = (card.joinCode || '').trim().toUpperCase();
  const opens = async (s: Student) => {
    if (typedCode) return (s.joinCode || '').trim().toUpperCase() === typedCode;
    if (card.studentUid) return s.studentUid === card.studentUid;
    return (
      s.id === card.studentId ||
      s.cardId === cardId ||
      Boolean(s.cardIds?.includes(cardId ?? '')) ||
      (!s.cardId && (await cardIdFor(s.id)) === cardId)
    );
  };
  const flags = await Promise.all(loaded.map(opens));
  const local = pick(loaded.filter((_, i) => flags[i]));
  if (local) return local;
  if (namesOnly && !typedCode) return pick(await fetchAttendanceRoster({ cardId, studentUid: card.studentUid, studentId: card.studentId })) ?? { problem: 'NOT_FOUND' };

  const mine = collection(db, 'students');
  const read = async (q: Parameters<typeof getDocs>[0]) => {
    const snap = await getDocs(q);
    trackWorkspaceReads(teacherId, Math.max(1, snap.size));
    return Promise.all(
      snap.docs.filter((d) => (d.data() as Student).isDeleted !== true).map(async (d) => ({ ...(await withGroups(d.data() as Student)), id: d.id }) as Student)
    );
  };
  if (typedCode) {
    const byCode = await read(query(mine, where('teacherId', '==', teacherId), where('joinCode', '==', typedCode)));
    return pick(byCode) ?? { problem: 'NOT_FOUND' };
  }
  if (card.studentUid) return pick(await read(query(mine, where('teacherId', '==', teacherId), where('studentUid', '==', card.studentUid)))) ?? { problem: 'NOT_FOUND' };
  const stored = pick(await read(query(mine, where('teacherId', '==', teacherId), where('cardIds', 'array-contains', cardId))));
  if (stored) return stored;
  // an old card of this teacher whose record has no stored number yet
  if (card.studentId && card.teacherId === teacherId) {
    const snap = await getDoc(doc(db, 'students', card.studentId));
    const d = snap.data() as Student | undefined;
    if (d && d.teacherId === teacherId && d.isDeleted !== true) return { student: { ...(await withGroups(d)), id: snap.id } };
  }
  return { problem: 'NOT_FOUND' };
}

// ---------- shared queries: the dashboard, the attendance sheet and the timetable read these once ----------
const TEN_MINUTES = 10 * 60 * 1000;
export const schedulesQuery = (teacherId: string) => ({
  queryKey: ['ws-schedules', teacherId],
  queryFn: () => fetchSchedules(teacherId),
  staleTime: TEN_MINUTES,
});
export const sessionChangesQuery = (teacherId: string) => ({
  queryKey: ['ws-session-changes', teacherId],
  queryFn: () => fetchSessionChanges(teacherId, addDays(todayDateKey(), -7)),
  staleTime: TEN_MINUTES,
});
export const dayPaymentsQuery = (teacherId: string, dateKey: string) => ({
  queryKey: ['ws-day-payments', teacherId, dateKey],
  queryFn: () => fetchDayPayments(teacherId, dateKey),
  staleTime: TEN_MINUTES,
});
