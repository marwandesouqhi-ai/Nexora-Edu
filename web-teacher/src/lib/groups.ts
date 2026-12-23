import type { AttendanceSessionDoc, AttendanceSessionEntry, Student } from '../types/models';

/**
 * One student record can be in several groups. `groupIds` / `groupNames` are parallel lists, the first one is the main
 * group and equals `groupName`. Inside a class screen a student appears once per group: such a row is the same record
 * with `groupId` and `groupName` of that group (`GroupRow`).
 */
export const NO_GROUP = 'بدون مجموعة';
export const ALL_GROUPS = 'الكل';

export interface GroupRef {
  id: string;
  name: string;
}
export type GroupRow = Student & { groupId: string | null; rowKey: string };

export const cleanGroupName = (v: string) => v.trim().replace(/\s+/g, ' ').slice(0, 60);

const ids = new Map<string, Promise<string>>();
/** Same id as `groupIdFor` in functions/enrollment.js. */
export function groupIdFor(teacherId: string, name: string): Promise<string> {
  const key = `${teacherId}:${cleanGroupName(name)}`;
  let id = ids.get(key);
  if (!id) {
    id = crypto.subtle
      .digest('SHA-256', new TextEncoder().encode(key))
      .then((buf) => `g${Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 20)}`);
    ids.set(key, id);
  }
  return id;
}

/** Fills the group lists of a record the server has not completed yet (just created, or saved by an older app). */
export async function withGroups<T extends { teacherId: string; groupName: string; groupIds?: string[]; groupNames?: string[] }>(s: T): Promise<T> {
  if (Array.isArray(s.groupIds) && Array.isArray(s.groupNames) && s.groupIds.length === s.groupNames.length) return s;
  const names = s.groupName && s.groupName !== NO_GROUP ? [s.groupName] : [];
  return { ...s, groupNames: names, groupIds: await Promise.all(names.map((n) => groupIdFor(s.teacherId, n))) };
}

export function groupsOf(s: Partial<Pick<Student, 'groupIds' | 'groupNames'>>): GroupRef[] {
  return (s.groupNames ?? []).map((name, i) => ({ name, id: s.groupIds?.[i] ?? '' }));
}

export function namesOf(s: Pick<Student, 'groupName' | 'groupNames'>): string[] {
  return s.groupNames ?? (s.groupName ? [s.groupName] : []);
}

export const inGroup = (s: Pick<Student, 'groupName' | 'groupNames'>, group: string) => group === ALL_GROUPS || namesOf(s).includes(group);

export const groupsLabel = (s: Pick<Student, 'groupName' | 'groupNames'>) => namesOf(s).join('، ') || NO_GROUP;

export function rowFor(s: Student, group: GroupRef | null): GroupRow {
  return { ...s, groupId: group?.id || null, groupName: group?.name ?? s.groupName, rowKey: `${s.id}_${group?.id ?? ''}` };
}

/** One row per student and group; with a group chosen, only that group's rows. */
export function groupRows(students: Student[], group: string = ALL_GROUPS): GroupRow[] {
  return students.flatMap((s) => {
    const mine = groupsOf(s).filter((g) => group === ALL_GROUPS || g.name === group);
    if (mine.length) return mine.map((g) => rowFor(s, g));
    return group === ALL_GROUPS ? [rowFor(s, null)] : [];
  });
}

/**
 * Where the attendance of a row is stored. Days recorded before groups had their own entry keep their old key (the
 * student id alone), so an old day is still read and corrected in place.
 */
export function attendanceSlot(
  session: Pick<AttendanceSessionDoc, 'entries'> | null | undefined,
  row: { id: string; groupId?: string | null; groupName: string }
): { key: string; groupId: string | null; entry: AttendanceSessionEntry | undefined } {
  const old = session?.entries[row.id];
  if (old && !old.groupId && (!row.groupId || old.groupName === row.groupName)) return { key: row.id, groupId: null, entry: old };
  const key = row.groupId ? `${row.id}_${row.groupId}` : row.id;
  return { key, groupId: row.groupId || null, entry: session?.entries[key] };
}

export const attendanceDocId = (studentId: string, dateKey: string, groupId: string | null) =>
  `${studentId}_${dateKey}${groupId ? `_${groupId}` : ''}`;
