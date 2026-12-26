// The four checks to make after a release, one test each: family dashboards, teacher and assistant lists, storage page, team file rights.
import { EMU, PROJECT_ID } from '../support/env.mjs';
import { auth, code, createAssistant, createOwner, createStudent, createTeacher, createUser, db, idToken, poll, rules, uniq } from '../support/backend.mjs';
import { card, link, signedIn } from '../support/enrollment.mjs';
import { expect, loginStaff, nav, test } from '../support/ui.mjs';

const BUCKET = `${PROJECT_ID}.appspot.com`;

/** Uploads as a signed-in browser would, or as the server when the token is "owner" (the emulator's admin token). */
async function upload(name, token, contentType = 'application/pdf', body = '%PDF-1.4 e2e') {
  const data = `--e2e\r\nContent-Type: application/json; charset=utf-8\r\n\r\n${JSON.stringify({ name, contentType })}\r\n--e2e\r\nContent-Type: ${contentType}\r\n\r\n${body}\r\n--e2e--`;
  return (await fetch(`http://${EMU.storage}/v0/b/${BUCKET}/o?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { Authorization: token === 'owner' ? 'Bearer owner' : `Firebase ${token}`, 'X-Goog-Upload-Protocol': 'multipart', 'Content-Type': 'multipart/related; boundary=e2e' },
    body: data,
  })).status;
}

test('24.1 a linked student and a linked parent each open their dashboard, and the closed collections stay closed', async ({ open }) => {
  const teacher = await createTeacher();
  const s = await createStudent(teacher, { group: 'السبت' });
  const other = await createStudent(teacher, { group: 'السبت' });
  const [student, parent] = [await createUser('student'), await createUser('parent')];
  await link(teacher, s, student);
  await link(teacher, s, parent, true);
  await poll(async () => {
    const d = (await db.doc(`student_dashboards/${s.id}`).get()).data();
    return d?.studentUid === student.uid && d.guardianUids?.includes(parent.uid);
  }, { timeout: 90_000, what: 'the dashboard of both accounts' });
  for (const account of [student, parent]) {
    const page = await signedIn(open, account);
    await expect(card(page, teacher)).toContainText('السبت', { timeout: 60_000 });
    const token = await idToken(account.email);
    expect((await rules.get(`student_dashboards/${s.id}`, token)).status).toBe(200);
    for (const p of [`students/${s.id}`, `student_dashboards/${other.id}`]) expect((await rules.get(p, token)).status, p).toBe(403);
  }
});

test('24.2 the teacher and the assistant see the students of their own workspace only', async ({ open }) => {
  const [teacher, stranger] = [await createTeacher(), await createTeacher()];
  const mine = await createStudent(teacher);
  const theirs = await createStudent(stranger);
  const assistant = await createAssistant(teacher, { canManageStudents: true, canScanQr: true });
  for (const account of [teacher, assistant]) {
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, account.email);
    await nav(page, 'كشف الحضور السريع');
    await expect(page.getByText(mine.fullName).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(theirs.fullName)).toHaveCount(0);
    const token = await idToken(account.email);
    expect((await rules.get(`students/${mine.id}`, token)).status).toBe(200);
    expect((await rules.get(`students/${theirs.id}`, token)).status).toBe(403);
  }
});

test('24.3 the owner sees the sizes on the storage page, and nothing is deleted by looking', async ({ open }) => {
  const owner = await createOwner();
  const teacher = await createTeacher();
  const file = `materials/${teacher.uid}/${uniq()}.pdf`;
  expect(await upload(file, 'owner')).toBe(200);
  const admin = await open('admin', '/');
  await loginStaff(admin, owner.email);
  await nav(admin, 'تنظيف التخزين');
  await expect(admin.getByRole('heading', { name: 'تنظيف التخزين' })).toBeVisible();
  await expect(admin.getByRole('region', { name: 'المساحة المستخدمة' })).toContainText(/\d.*(كيلو|ميجا|جيجا)/, { timeout: 60_000 });
  await expect(admin.locator('dl > div').filter({ hasText: 'مواد المدرسين وصور الأسئلة' })).toContainText(/[1-9]\d* ملف/);
  await expect(admin.getByText('تعذر حساب المساحة')).toHaveCount(0);
  await expect(admin.getByText('مفيش عمليات تنظيف لسه.')).toBeVisible();
  expect((await db.collection('storage_cleanups').get()).size).toBe(0);
});

test('24.4 changing a permission on the team page gives an older assistant account its file rights', async ({ open }) => {
  const teacher = await createTeacher();
  // every real assistant has a code, and the rules ask for it on each change
  const assistant = await createAssistant(teacher, { canScanQr: true, assistantCode: code('AST') });
  const claims = async () => (await auth.getUser(assistant.uid)).customClaims ?? {};
  const path = () => `exam_files/${teacher.uid}/e1/p_${uniq()}.pdf`;
  expect(await upload(path(), await idToken(assistant.email)), 'before').toBe(403);
  const page = await open('teacher', '/?login=1');
  await loginStaff(page, teacher.email);
  await nav(page, 'إدارة المساعدين');
  const row = page.locator('tr, li, article, div').filter({ hasText: assistant.email }).filter({ has: page.getByRole('button', { name: /الامتحانات/ }) }).last();
  await row.getByRole('button', { name: /الامتحانات/ }).first().click();
  await expect(page.getByText('تم تحديث صلاحيات المساعد')).toBeVisible({ timeout: 30_000 });
  await poll(async () => (await claims()).staffExams === true && (await claims()).staffOf === teacher.uid, { timeout: 60_000, what: 'the file rights on the account' });
  expect(await upload(path(), await idToken(assistant.email)), 'after').toBe(200);
});
