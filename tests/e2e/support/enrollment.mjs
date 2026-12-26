// Shared by the account, group and payment specs (09, 10, 11).
import { call, db, idToken, monthKey, poll } from './backend.mjs';
import { accountSignIn, expect, loginStaff, nav } from './ui.mjs';

export const ref = (s) => db.doc(`students/${s.id}`);
export const chargeRef = (s, month = monthKey()) => db.doc(`subscriptions/${s.id}_${month}`);
export const recordsOf = async (t) => (await db.collection('students').where('teacherId', '==', t.uid).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
export const good = (r) => { expect(r.ok, r.message).toBe(true); return r.data; };
export const waitCharge = (s) => poll(async () => (await chargeRef(s).get()).data(), { timeout: 90_000, what: 'first monthly charge' });

/** The teacher's browser, with the WhatsApp window replaced by a note of the address it would open. */
export async function teacherPage(open, teacher) {
  const page = await open('teacher', '/?login=1');
  await loginStaff(page, teacher.email);
  await nav(page, 'الطلاب والمجموعات');
  await page.evaluate(() => { window.open = (u) => { window.__sent = String(u); return null; }; });
  return page;
}
export const openStudent = (page, s) => page.getByRole('button', { name: `المزيد عن ${s.fullName}` }).filter({ visible: true }).first().click();
/** Sends the invitation from the student panel and returns the path of the link inside the WhatsApp message. */
export async function sentInvite(page, button) {
  await page.evaluate(() => { window.__sent = ''; });
  await page.getByRole('button', { name: button }).filter({ visible: true }).last().click();
  const url = await poll(() => page.evaluate(() => window.__sent), { timeout: 90_000, what: 'WhatsApp message' });
  const link = new URL(url).searchParams.get('text').match(/\/invite\?token=\S+/)?.[0];
  expect(link, 'the message must carry the personal link').toBeTruthy();
  return link;
}
export async function link(teacher, s, account, guardian = false, childId) {
  const { token } = good(await call(guardian ? 'createGuardianInviteLink' : 'createStudentInviteLink', { studentId: s.id }, await idToken(teacher.email)));
  return good(await call(guardian ? 'redeemGuardianInviteLink' : 'redeemStudentInviteLink', { token, childId }, await idToken(account.email)));
}
export async function signedIn(open, account) {
  const page = await open('student', '/account');
  await accountSignIn(page, account.email);
  // opening another page before the session is saved would cut the sign-in off
  await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('firebase:authUser:')), null, { timeout: 60_000 });
  return page;
}
export const card = (page, teacher) => page.getByRole('region', { name: new RegExp(teacher.name) });
export const tab = (page, name) => page.getByRole('tab', { name, exact: true }).click();
