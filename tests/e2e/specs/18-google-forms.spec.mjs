import { createRequire } from 'node:module';
import { auth, createTeacher, db, poll } from '../support/backend.mjs';
import { expect, loginStaff, nav, test } from '../support/ui.mjs';

const { parseGoogleFormPayload } = createRequire(import.meta.url)('../../../functions/googleForms.js');
const PICKED = '1PickedFormIdForTheTest';
const TOKEN = `stand-in-${'x'.repeat(30)}`;

/** Stands in for Google's two scripts, which the tests cannot reach. `google.next` says how the next step ends. */
function fakeGoogle({ PICKED, TOKEN }) {
  const calls = { grants: [], pickers: [] };
  const next = { grant: 'ok', pick: 'ok' };
  class View {
    setMode() { return this; }
    setFileIds(ids) { this.ids = ids; return this; }
  }
  class Builder {
    addView(v) { this.view = v; return this; }
    setOAuthToken(t) { this.token = t; return this; }
    setDeveloperKey(k) { this.key = k; return this; }
    setAppId(i) { this.appId = i; return this; }
    setLocale() { return this; }
    setTitle() { return this; }
    setCallback(cb) { this.cb = cb; return this; }
    build() {
      return { setVisible: () => {
        calls.pickers.push({ token: this.token, appId: this.appId, ids: this.view.ids ?? null });
        this.cb({ action: 'loaded' });
        setTimeout(() => this.cb(next.pick === 'ok' ? { action: 'picked', docs: [{ id: PICKED }] } : { action: 'cancel' }), 50);
      } };
    }
  }
  window.fake = { calls, next };
  window.google = {
    accounts: { oauth2: {
      hasGrantedAllScopes: (r) => r.granted,
      initTokenClient: (o) => ({ requestAccessToken: () => {
        calls.grants.push({ scope: o.scope, prompt: o.prompt });
        if (next.grant === 'blocked') o.error_callback({ type: 'popup_failed_to_open' });
        else if (next.grant === 'closed') o.error_callback({ type: 'popup_closed' });
        else o.callback({ access_token: TOKEN, expires_in: 3599, granted: next.grant === 'ok' });
      } }),
    } },
    picker: { DocsView: View, DocsViewMode: { LIST: 'list' }, ViewId: { FORMS: 'forms' }, PickerBuilder: Builder },
  };
}

const choice = (title, options, correct, extra = {}) => ({
  title,
  questionItem: { ...extra, question: { choiceQuestion: { type: 'RADIO', options: options.map((value) => ({ value })) }, grading: { pointValue: 2, correctAnswers: { answers: [{ value: correct }] } } } },
});

test('18.1 a teacher picks one Google Form, sees what was left out, and gets an exam without touching any account', async ({ open }) => {
  const teacher = await createTeacher();
  const page = await open('teacher', '/?login=1');
  await page.addInitScript(fakeGoogle, { PICKED, TOKEN });
  const sent = [];
  await page.route('**/importGoogleFormQuestions', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fallback();
    sent.push(r.request().postDataJSON().data);
    return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { result: { formId: PICKED, ...parseGoogleFormPayload({
      info: { title: 'مراجعة الحركة' },
      items: [
        { title: 'اقرأ القطعة', textItem: {} },
        choice('ما الشكل؟', ['أ', 'ب'], 'أ', { image: { contentUri: 'x' } }),
        choice('كم الناتج؟', ['1', '2', '3', '4', '5', '6', '7', '8'], '8'),
      ],
    }) } } });
  });
  await page.reload();
  await loginStaff(page, teacher.email);
  await nav(page, 'الامتحانات والجدول');
  await page.getByRole('tab', { name: 'بنك الأسئلة والامتحان الذكي' }).click();
  await page.getByRole('button', { name: 'استيراد من Google Forms' }).click();
  const d = page.getByRole('dialog', { name: 'استيراد أسئلة من Google Forms' });
  const choose = d.getByRole('button', { name: 'اختيار نموذج من Google' });
  const set = (v) => page.evaluate((x) => Object.assign(window.fake.next, x), v);

  await test.step('each way it can stop has its own message, and trying again asks Google again', async () => {
    await set({ grant: 'blocked' });
    await choose.click();
    await expect(d.getByRole('alert')).toContainText('النوافذ المنبثقة');
    await set({ grant: 'refused' });
    await choose.click();
    await expect(d.getByRole('alert')).toContainText('ووافق على الإذن');
    await set({ grant: 'closed' });
    await choose.click();
    await expect(d.getByRole('alert')).toHaveCount(0);
    await set({ grant: 'ok', pick: 'cancel' });
    await choose.click();
    await expect(choose).toBeEnabled();
    expect(sent).toHaveLength(0);
  });
  await test.step('a student link is refused, an edit link opens that form in the picker', async () => {
    await d.getByRole('button', { name: 'أو الصق رابط نموذج يدوياً' }).click();
    const link = d.getByLabel('رابط التعديل الخاص بـ Google Form');
    await link.fill('https://docs.google.com/forms/d/e/1FAIpQLScExampleExample/viewform');
    await d.getByRole('button', { name: 'فتح النموذج' }).click();
    await expect(d.getByRole('alert')).toContainText('رابط الطلاب');
    await link.fill(`https://docs.google.com/forms/d/${PICKED}/edit`);
    await set({ pick: 'ok' });
    await d.getByRole('button', { name: 'فتح النموذج' }).click();
  });
  await test.step('the teacher sees what did not come over', async () => {
    await expect(d.getByText('قطعة أو نص بين الأسئلة لم يُنقل')).toBeVisible();
    await expect(d.getByText('السؤال فيه صورة لم تُنقل')).toBeVisible();
    await expect(d.getByText('السؤال فيه 8 اختيارات')).toBeVisible();
    await expect(d.getByLabel('الإجابة الصحيحة للسؤال 2')).toHaveValue('8');
  });
  await test.step('only the picked form was asked for, with the narrow permission', async () => {
    const calls = await page.evaluate(() => window.fake.calls);
    expect(new Set(calls.grants.map((g) => g.scope))).toEqual(new Set(['https://www.googleapis.com/auth/drive.file']));
    expect(new Set(calls.grants.map((g) => g.prompt))).toEqual(new Set(['select_account'])); // the forms may be on another account
    expect(calls.grants).toHaveLength(4); // the fourth permission is used again for the link
    expect(calls.pickers.at(-1)).toEqual({ token: TOKEN, appId: '980653542081', ids: PICKED });
    expect(sent).toEqual([{ formUrlOrId: PICKED, accessToken: TOKEN }]);
  });
  await test.step('it is saved with its exam', async () => {
    await d.getByRole('button', { name: 'حفظ 2 سؤال وإنشاء الامتحان' }).click();
    await expect(d).toHaveCount(0, { timeout: 20_000 });
    const mine = (c) => db.collection(c).where('teacherId', '==', teacher.uid).get();
    await poll(async () => (await mine('generated_exams')).size === 1, { what: 'the exam' });
    expect((await mine('question_bank')).size).toBe(2);
  });
  await test.step('the sign-in of the teacher is unchanged', async () => {
    expect((await auth.getUser(teacher.uid)).providerData.map((p) => p.providerId)).toEqual(['password']);
    const again = await open('teacher', '/?login=1');
    await loginStaff(again, teacher.email);
  });
  expect(page.consoleErrors).toEqual([]);
});
