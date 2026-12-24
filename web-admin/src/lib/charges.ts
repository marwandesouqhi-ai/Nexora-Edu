import type { AttendanceSessionDoc, AttendanceSessionEntry, Student, Subscription } from '../types/models';

/**
 * What the admin preview shows must be what the teacher sees. These read stored data the way the teacher site does
 * (web-teacher/src/lib/groups.ts and enrollmentApi.ts).
 */
const round2 = (n: number) => Math.round(n * 100) / 100;

export interface StudentCharge {
  id: string;
  status: 'PAID' | 'UNPAID';
  /** After the discount. */
  due: number;
  paid: number;
}

/** The one charge of a student for a month: the stored one, or what will be issued. A free or stopped student gets no new one. */
export function chargeOf(student: Student, monthKey: string, stored: Subscription[] | undefined): StudentCharge | null {
  const c = stored?.find((x) => x.kind !== 'EXTRA_GROUP');
  if (!c) return student.monthlyFee > 0 && student.status !== 'INACTIVE' ? { id: `${student.id}_${monthKey}`, status: 'UNPAID', due: student.monthlyFee, paid: 0 } : null;
  // part-paid before full payment became the rule: only the rest is due
  const due = c.status === 'PARTIAL' ? round2(Math.max(0, (c.originalAmount ?? c.amount) - (c.discount ?? 0) - c.paidAmount)) : c.amount;
  return { id: c.id, status: c.status === 'PAID' ? 'PAID' : 'UNPAID', due, paid: c.paidAmount };
}

export function chargesByStudent(subs: Subscription[]): Map<string, Subscription[]> {
  const map = new Map<string, Subscription[]>();
  for (const s of subs) if (!s.isDeleted) map.set(s.studentId, [...(map.get(s.studentId) ?? []), s]);
  return map;
}

export interface MoneyTotals {
  collected: number;
  remaining: number;
}
export function moneyOf(students: Student[], monthKey: string, subs: Subscription[]): MoneyTotals {
  const by = chargesByStudent(subs);
  return {
    collected: round2(subs.reduce((a, s) => a + (s.isDeleted ? 0 : s.paidAmount), 0)),
    remaining: round2(students.reduce((a, s) => {
      const c = chargeOf(s, monthKey, by.get(s.id));
      return a + (c && c.status !== 'PAID' ? c.due : 0);
    }, 0)),
  };
}

export const groupNamesOf = (s: Pick<Student, 'groupName' | 'groupNames'>): string[] => s.groupNames ?? (s.groupName ? [s.groupName] : []);

/** One row per student and group: attendance is taken for each group on its own. */
export interface GroupRow extends Student {
  groupId: string | null;
  rowKey: string;
}
export function groupRows(students: Student[], group = 'الكل'): GroupRow[] {
  return students.flatMap((s) => {
    const groups = (s.groupNames ?? []).map((name, i) => ({ name, id: s.groupIds?.[i] ?? null }));
    if (!groups.length) return group === 'الكل' || s.groupName === group ? [{ ...s, groupId: null, rowKey: s.id }] : [];
    return groups.filter((g) => group === 'الكل' || g.name === group).map((g) => ({ ...s, groupName: g.name, groupId: g.id, rowKey: `${s.id}_${g.id ?? ''}` }));
  });
}

/** Days recorded before groups had their own entry keep the student id alone as their key. */
export function attendanceEntry(session: Pick<AttendanceSessionDoc, 'entries'> | null | undefined, row: { id: string; groupId?: string | null; groupName: string }): AttendanceSessionEntry | undefined {
  const old = session?.entries[row.id];
  if (old && !old.groupId && (!row.groupId || old.groupName === row.groupName)) return old;
  return session?.entries[row.groupId ? `${row.id}_${row.groupId}` : row.id];
}
