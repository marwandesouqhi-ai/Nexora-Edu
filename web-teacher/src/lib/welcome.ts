import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './firebase';

/** The welcome inside the app (never an email). Same file on the student and teacher sites. */

/** Accounts older than the feature are not welcomed. */
const WELCOME_FROM = Date.UTC(2026, 11, 25);
const seenKey = (uid: string) => `nexora_welcome_seen_${uid}`;

/** No time yet means the account is being created right now. */
export const isNewAccount = (createdMs: number | null | undefined): boolean => createdMs == null || Number.isNaN(createdMs) || createdMs >= WELCOME_FROM;

export function welcomeSeenHere(uid: string): boolean {
  try {
    return localStorage.getItem(seenKey(uid)) === '1';
  } catch {
    return false;
  }
}
export function rememberWelcomeHere(uid: string): void {
  try {
    localStorage.setItem(seenKey(uid), '1');
  } catch {
    // the profile still remembers it
  }
}
/** On the profile, so another device does not welcome the same person again. */
export function saveWelcomeSeen(uid: string): void {
  rememberWelcomeHere(uid);
  void updateDoc(doc(db, 'users', uid), { welcomeSeenAt: serverTimestamp(), updatedAt: serverTimestamp() }).catch(() => undefined);
}

const TITLE = /^(?:(?:[أاإدم]|mr|mrs|ms|dr)\s*[./]\s*|(?:mr|mrs|ms|dr|مستر|مس|ميس|دكتور|دكتورة|أستاذ|استاذ|أستاذة|استاذة|الأستاذ|الاستاذ|الدكتور|مهندس)\s+)+/i;
/** Half of a name on their own: they are said with the word after them. */
const FIRST_HALF = /^(?:عبد|أبو|ابو|أم|ام)$/;

/** "أ. مروان أحمد" -> "مروان". Without a name, the part of the address before the @. React escapes it where it is shown. */
export function firstName(name?: string | null, email?: string | null): string {
  const words = (name ?? '').replace(/[\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().replace(TITLE, '').split(/\s+/).filter(Boolean);
  const first = words[0] && FIRST_HALF.test(words[0]) && words[1] ? `${words[0]} ${words[1]}` : words[0];
  return (first || (email ?? '').split('@')[0]).slice(0, 30);
}
export const greeting = (name?: string | null, email?: string | null): string => {
  const who = firstName(name, email);
  return who ? `أهلًا يا ${who}، نورت Nexora Edu` : 'أهلًا بيك، نورت Nexora Edu';
};
