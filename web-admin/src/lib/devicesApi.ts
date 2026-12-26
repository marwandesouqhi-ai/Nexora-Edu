import { httpsCallable } from 'firebase/functions';
import { collection, getDocs, limit, orderBy, query, startAfter, where, type DocumentSnapshot, type QueryConstraint, type Timestamp } from 'firebase/firestore';
import { db, functions } from './firebase';

/** Signed-in devices and the sign-in log. Written by functions/deviceSessions.js only. */
interface Origin {
  id: string;
  uid: string | null;
  name: string | null;
  email: string | null;
  role: string | null;
  portal: string | null;
  ip?: string;
  country?: string | null;
  platform?: string;
  device?: string;
  browser?: string;
  timezone?: string | null;
}
export interface DeviceSession extends Origin {
  uid: string;
  firstAt: Timestamp;
  lastAt: Timestamp;
}
export interface LoginEvent extends Origin {
  type: string;
  actorName?: string | null;
  at: Timestamp;
}
export interface DeviceFilter {
  portal: '' | 'student' | 'teacher' | 'admin';
  /** A whole address: an IP or an email. */
  search: string;
}
export interface Page<T> {
  rows: T[];
  next: DocumentSnapshot | null;
}

const PAGE = 25;
async function page<T>(name: string, time: string, fixed: QueryConstraint[], f: DeviceFilter, after: DocumentSnapshot | null): Promise<Page<T>> {
  const search = f.search.trim().toLowerCase();
  // one filter at a time: a search looks in every site
  const by = search ? [where(search.includes('@') ? 'email' : 'ip', '==', search)] : f.portal ? [where('portal', '==', f.portal)] : [];
  const snap = await getDocs(query(collection(db, name), ...fixed, ...by, orderBy(time, 'desc'), ...(after ? [startAfter(after)] : []), limit(PAGE)));
  return { rows: snap.docs.map((d) => ({ ...d.data(), id: d.id }) as T), next: snap.size === PAGE ? snap.docs[PAGE - 1] : null };
}
export const fetchDevices = (f: DeviceFilter, after: DocumentSnapshot | null) => page<DeviceSession>('device_sessions', 'lastAt', [where('active', '==', true)], f, after);
export const fetchLoginEvents = (f: DeviceFilter, after: DocumentSnapshot | null) => page<LoginEvent>('login_events', 'at', [], f, after);

const run = async (name: string, data: Record<string, unknown>) => void (await httpsCallable(functions, name)(data));
export const endDevice = (sessionId: string) => run('endDeviceSession', { sessionId });
export const endAccount = (uid: string) => run('endAccountSessions', { uid });

/** Requests to send the two Firebase emails, a day in Cairo at a time. Counted by functions/authEmails.js. */
export interface EmailDay {
  day: string;
  verify: number;
  reset: number;
}
export async function fetchEmailDays(): Promise<EmailDay[]> {
  const snap = await getDocs(query(collection(db, 'auth_email_daily'), orderBy('day', 'desc'), limit(30)));
  return snap.docs.map((d) => ({ day: d.id, verify: Number(d.data().verify) || 0, reset: Number(d.data().reset) || 0 }));
}
