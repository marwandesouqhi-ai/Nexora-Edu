/**
 * The real classes of a day: the weekly timetable, minus the classes cancelled on that day, plus the extra ones
 * (functions/sessions.js). All days are Cairo days. The same file is in web-teacher and web-student.
 */
export interface WeeklySlot {
  id: string;
  groupName: string;
  dayOfWeek: string;
  startTime: string;
  endTime?: string | null;
  location?: string | null;
}
export interface SessionChange {
  id: string;
  kind: 'CANCELLED' | 'EXTRA';
  scheduleId: string | null;
  dateKey: string;
  groupName: string;
  startTime: string;
  endTime: string | null;
  location: string | null;
  note: string | null;
}
export interface ClassSession {
  key: string;
  dateKey: string;
  groupName: string;
  startTime: string;
  endTime: string | null;
  location: string | null;
  note: string | null;
  scheduleId: string | null;
  /** The document to undo: a cancelled class, or an extra one. */
  changeId: string | null;
  cancelled: boolean;
  extra: boolean;
}

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const DAY_NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const at = (dateKey: string) => new Date(`${dateKey}T12:00:00Z`);

export const dayName = (dateKey: string) => DAY_NAMES[at(dateKey).getUTCDay()];
export const addDays = (dateKey: string, days: number) => new Date(at(dateKey).getTime() + days * 86400000).toISOString().slice(0, 10);

/** Minutes since midnight of "04:30 م", "16:30" or their Arabic digits. */
export function minutesOf(time: string): number {
  const t = time.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
  const m = /(\d{1,2})(?::(\d{2}))?/.exec(t);
  if (!m) return 0;
  let h = Number(m[1]);
  if (/م|pm/i.test(t) && h < 12) h += 12;
  if (/ص|am/i.test(t) && h === 12) h = 0;
  return h * 60 + Number(m[2] ?? 0);
}

export function sessionsOn(dateKey: string, slots: WeeklySlot[], changes: SessionChange[]): ClassSession[] {
  const day = DAYS[at(dateKey).getUTCDay()];
  const today = changes.filter((c) => c.dateKey === dateKey);
  const cancelled = new Map(today.filter((c) => c.kind === 'CANCELLED').map((c) => [c.scheduleId, c]));
  const weekly = slots
    .filter((s) => s.dayOfWeek === day)
    .map((s): ClassSession => {
      const off = cancelled.get(s.id);
      return {
        key: `${s.id}_${dateKey}`, dateKey, groupName: s.groupName, startTime: s.startTime, endTime: s.endTime ?? null, location: s.location ?? null,
        note: off?.note ?? null, scheduleId: s.id, changeId: off?.id ?? null, cancelled: Boolean(off), extra: false,
      };
    });
  const extra = today
    .filter((c) => c.kind === 'EXTRA')
    .map((c): ClassSession => ({
      key: c.id, dateKey, groupName: c.groupName, startTime: c.startTime, endTime: c.endTime, location: c.location,
      note: c.note, scheduleId: null, changeId: c.id, cancelled: false, extra: true,
    }));
  return [...weekly, ...extra].sort((a, b) => minutesOf(a.startTime) - minutesOf(b.startTime));
}

export const sessionsBetween = (from: string, days: number, slots: WeeklySlot[], changes: SessionChange[]) =>
  Array.from({ length: days }, (_, i) => sessionsOn(addDays(from, i), slots, changes)).flat();
