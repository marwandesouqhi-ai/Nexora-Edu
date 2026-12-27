import type { SessionChange } from './sessions';
import { httpsCallable } from 'firebase/functions';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db, functions } from './firebase';
import type { ReviewStatus } from './directPayApi';
import { withVerifiedEmailRetry } from './emailVerificationApi';

/**
 * The signed-in student / parent account. One `student_dashboards` document per teacher record (written by the server,
 * see functions/dashboards.js), so opening the page costs one read per teacher. Everything here is read-only.
 */
export interface DashCharge {
  monthKey: string;
  monthLabel: string;
  groupName: string;
  /** A paid group charge of the earlier design, kept for its receipt. */
  extraGroup: boolean;
  originalAmount: number;
  discount: number;
  amount: number;
  status: 'PAID' | 'UNPAID';
  method: string | null;
  paidDate: string | null;
  receiptNumber: string | null;
  /** The receipt the student sent for this month, if any. */
  review?: { id: string; status: ReviewStatus; reason: string | null };
}
export interface DashAttendance {
  dateKey: string;
  groupName: string;
  status: string;
  checkIn: string | null;
  checkOut: string | null;
}
export interface DashExam {
  title: string;
  score: number;
  max: number;
  date: string;
  groupName: string;
  notes: string | null;
}
export interface TeacherRecord {
  studentId: string;
  teacherId: string;
  studentUid: string | null;
  studentName: string;
  /** Empty when a parent is linked, because they read the same record. The student gets it with the agenda. */
  studentCode: string;
  /** The permanent card number; the same on every record of one student. */
  cardId?: string | null;
  /** false when this teacher stopped the student. The history stays. */
  active?: boolean;
  teacherName: string;
  subject: string;
  gradeLevel: string;
  groups: { id: string; name: string }[];
  monthlyFee: number;
  currency: string;
  charges?: Record<string, DashCharge>;
  attendance?: Record<string, DashAttendance>;
  exams?: Record<string, DashExam>;
  /** Online exams handed in whose grade is not published yet: the day of each. */
  submitted?: Record<string, string>;
}
export interface Person {
  /** 'self' for the student's own account, otherwise the child id the parent confirmed. */
  id: string;
  name: string;
  self: boolean;
  records: TeacherRecord[];
}
interface ChildLink {
  studentId: string;
  childId: string;
  studentName: string;
}

async function childLinks(uid: string): Promise<ChildLink[]> {
  const snap = await getDocs(query(collection(db, 'guardian_students'), where('guardianUid', '==', uid)));
  return snap.docs.map((d) => d.data() as ChildLink & { status: string }).filter((l) => l.status === 'ACTIVE');
}

/** Children this parent already follows, one entry per child. */
export async function fetchChildren(uid: string): Promise<{ id: string; name: string }[]> {
  const byId = new Map<string, string>();
  (await childLinks(uid)).forEach((l) => byId.has(l.childId) || byId.set(l.childId, l.studentName));
  return Array.from(byId, ([id, name]) => ({ id, name }));
}

/** One card per person, whatever the number of teachers; null without a real enrolment. */
export function cardOf(records: TeacherRecord[]) {
  const r = records.find((x) => x.cardId) ?? records[0];
  if (!r) return null;
  const live = records.find((x) => x.active !== false) ?? r;
  return { id: r.studentId, teacherId: r.teacherId, fullName: live.studentName, gradeLevel: live.gradeLevel, cardId: r.cardId, studentUid: r.studentUid };
}

export async function fetchPeople(uid: string): Promise<Person[]> {
  const dash = collection(db, 'student_dashboards');
  const [own, followed, links] = await Promise.all([
    getDocs(query(dash, where('studentUid', '==', uid))),
    getDocs(query(dash, where('guardianUids', 'array-contains', uid))),
    childLinks(uid),
  ]);
  const people = new Map<string, Person>();
  const add = (id: string, self: boolean, r: TeacherRecord) => {
    const p = people.get(id) ?? { id, self, name: r.studentName, records: [] };
    p.records.push(r);
    people.set(id, p);
  };
  own.docs.forEach((d) => add('self', true, d.data() as TeacherRecord));
  const childOf = new Map(links.map((l) => [l.studentId, l.childId]));
  followed.docs.forEach((d) => {
    const r = d.data() as TeacherRecord;
    add(childOf.get(r.studentId) ?? r.studentId, false, r);
  });
  return Array.from(people.values());
}

/** A message from a teacher to one group or to all students. */
export interface TeacherMessage {
  id: string;
  title: string;
  body: string;
  groupName: string;
  sender: string;
  at: number;
}
export interface Agenda {
  /** The student's own code; empty for a parent. */
  studentCode?: string;
  schedule: { id: string; groupName: string; dayOfWeek: string; startTime: string; endTime: string | null; location: string | null; notes: string | null }[];
  materials: { id: string; groupName: string; type: string; title: string; description: string | null; url: string | null; dueDate: string | null }[];
  /** Classes cancelled or added on one day, from today on. */
  changes?: SessionChange[];
  messages?: TeacherMessage[];
}
const AGENDA_TTL_MS = 10 * 60 * 1000;
const agendas = new Map<string, { at: number; data: Promise<Agenda> }>();
/** Schedule and homework of one teacher record, kept for ten minutes so moving between sections reads nothing. */
export function fetchAgenda(studentId: string, fresh = false): Promise<Agenda> {
  const kept = agendas.get(studentId);
  if (!fresh && kept && Date.now() - kept.at < AGENDA_TTL_MS) return kept.data;
  const data = httpsCallable<{ studentId: string }, Agenda>(functions, 'getStudentAgenda')({ studentId }).then((r) => r.data);
  agendas.set(studentId, { at: Date.now(), data });
  data.catch(() => agendas.delete(studentId));
  return data;
}

export interface InvitePreview {
  kind: 'STUDENT' | 'GUARDIAN';
  studentName: string;
  teacherName: string;
  subject: string;
  groups: string[];
  alreadyLinked: boolean;
}
export const previewInvite = async (token: string) =>
  (await httpsCallable<{ token: string }, InvitePreview>(functions, 'previewInvite')({ token })).data;

export async function redeemInvite(kind: InvitePreview['kind'], token: string, childId?: string): Promise<void> {
  const name = kind === 'STUDENT' ? 'redeemStudentInviteLink' : 'redeemGuardianInviteLink';
  const fn = httpsCallable<{ token: string; childId?: string }, { ok: boolean }>(functions, name);
  await withVerifiedEmailRetry(() => fn({ token, ...(childId ? { childId } : {}) }));
}

/** The invitation being opened, so confirming the email address in another tab leads back to it. */
const PENDING_KEY = 'nexora_pending_invite';
export const pendingInvite = {
  get: () => {
    try {
      return localStorage.getItem(PENDING_KEY) ?? '';
    } catch {
      return '';
    }
  },
  set: (token: string) => {
    try {
      if (token) localStorage.setItem(PENDING_KEY, token);
      else localStorage.removeItem(PENDING_KEY);
    } catch {
      // storage is off: the link in WhatsApp still works
    }
  },
};
export const inviteHref = (token: string) => `/invite?token=${encodeURIComponent(token)}`;
