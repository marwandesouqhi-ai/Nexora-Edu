// "دليل المواد الدراسية": the steps, the search, the filter of the directory, and the system and track in both sign-up forms.
import { allClasses, classPath, classSections, stages, subjectLabel } from '../../../web-student/seo/arabic-catalog.mjs';
import { signedIn } from '../support/enrollment.mjs';
import { expect, loginStaff, test } from '../support/ui.mjs';
import { APPS, PREFIX } from '../support/env.mjs';
import { createOffering, createTeacher, createUser, db, phone, uniq } from '../support/backend.mjs';

const SYSTEM = { general: 'ثانوية عامة', bac: 'بكالوريا' };
const pick = (page, name) => page.getByRole('button', { name, exact: true }).click();
const links = (page) => page.locator('section[aria-labelledby=class-subjects] a');
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function choose(page, c) {
  const stage = stages.find((s) => s.classes.includes(c));
  await pick(page, stage.short);
  await pick(page, ['الأول', 'التاني', 'التالت'][Number(c.grade.slice(-1)) - 1]);
  if (c.system) {
    await pick(page, SYSTEM[c.system]);
    await pick(page, c.branch);
  }
}

test('30.1 every class, branch and track shows its own subjects, on small phones and in both themes', async ({ open }) => {
  test.setTimeout(150_000);
  for (const [width, dark] of [[360, false], [390, true], [1280, false], [1280, true]]) {
    const page = await open('student', '/pricing', { viewport: { width, height: 800 } });
    await page.evaluate((d) => localStorage.setItem('nexora_theme', d ? 'dark' : 'light'), dark);
    await page.goto(`${APPS.student}/subjects/`);
    await expect(page.getByText('اختار المرحلة الأول.')).toBeVisible({ timeout: 30_000 });
    for (const c of allClasses) {
      await choose(page, c);
      await expect(page.getByRole('heading', { name: `مواد ${c.value}`, exact: true })).toBeVisible();
      const subjects = classSections(c).flatMap((p) => p.subjects);
      await expect(links(page)).toHaveText(subjects.map((s) => subjectLabel(s, c)));
      expect(await links(page).evaluateAll((all) => all.map((a) => a.getAttribute('href')))).toEqual(subjects.map((s) => `/explore?topic=${s.id}&class=${c.id}`));
      expect(new URL(page.url()).pathname).toBe(classPath(c));
      expect(await fits(page), `${c.id} at ${width}`).toBe(true);
    }
    // four long track names in two columns, none cut, and everything is big enough to press
    const bad = await page.locator('main button, main a').evaluateAll((all) => all.filter((e) => e.getBoundingClientRect().height < 44 || e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
    expect(bad).toEqual([]);
    const tops = await page.getByRole('group', { name: 'المسار' }).getByRole('button').evaluateAll((all) => new Set(all.map((e) => Math.round(e.getBoundingClientRect().top))).size);
    expect(tops).toBe(width < 1024 ? 2 : 1);
  }
});

test('30.2 changing a step empties the ones after it, the keyboard works, and the last choice comes back', async ({ open }) => {
  const page = await open('student', '/subjects/', { viewport: { width: 360, height: 740 } });
  const c = allClasses.find((x) => x.id === 'bac-2-business');
  await page.getByRole('button', { name: 'ثانوي', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'ثانوي', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('اختار الصف عشان نعرض مواده.')).toBeVisible();
  await page.getByRole('button', { name: 'التاني', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('اختار النظام: ثانوية عامة ولا بكالوريا.')).toBeVisible();
  await choose(page, c);
  await page.goto(`${APPS.student}/pricing`);
  await page.goto(`${APPS.student}/subjects/`);
  await expect(page.getByRole('heading', { name: `مواد ${c.value}`, exact: true })).toBeVisible({ timeout: 30_000 });
  await pick(page, 'ثانوية عامة');
  await expect(links(page)).toHaveCount(0);
  await expect(page.getByText('اختار الشعبة عشان نعرض موادها.')).toBeVisible();
  await pick(page, 'الأول');
  await expect(page.getByRole('group', { name: 'النظام' })).toHaveCount(0);
  await expect(links(page)).toHaveCount(7);
  await page.evaluate(() => localStorage.setItem('nexora_subjects_choice', '{broken'));
  await page.goto(`${APPS.student}/subjects/`);
  await expect(page.getByText('اختار المرحلة الأول.')).toBeVisible({ timeout: 30_000 });
});

test('30.3 the search opens the teachers of a class directly and keeps the hidden languages out', async ({ open }) => {
  const page = await open('student', '/subjects/', { viewport: { width: 360, height: 740 } });
  const box = page.getByRole('searchbox', { name: 'ابحث عن مادة' });
  await box.fill('فيزيا');
  await expect(page.getByRole('heading', { name: 'الفيزياء' })).toBeVisible({ timeout: 30_000 });
  expect(await fits(page)).toBe(true);
  await box.fill('ألماني');
  await expect(page.getByText('المادة دي مش في الدليل.', { exact: false })).toBeVisible();
  await box.fill('محاسبه');
  await page.getByRole('link', { name: 'تانية بكالوريا الأعمال' }).click();
  await expect(page).toHaveURL(/\/explore\?topic=accounting&class=bac-2-business$/);
  await expect(page.getByText('لسه مفيش مدرسين محاسبة', { exact: false })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('main').getByRole('link', { name: 'رجوع للمواد' }).last().click();
  await expect(page.getByRole('heading', { name: 'مواد تانية ثانوي (بكالوريا - الأعمال)' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/class=bac-2-business/);
  await expect(page.getByText('لسه مفيش مدرسين محاسبة', { exact: false })).toBeVisible();
});

test('30.4 an old teacher profile is general only; a track shows only the teachers of that track', async ({ open }) => {
  const [old, track, math] = [await createTeacher({ published: true }), await createTeacher({ published: true }), await createTeacher({ published: true })];
  await db.doc(`public_teachers/${track.uid}`).update({ gradeLevels: ['تالتة ثانوي (بكالوريا - الهندسة وعلوم الحاسب)'] });
  await db.doc(`public_teachers/${math.uid}`).update({ gradeLevels: ['تالتة ثانوي (علمي رياضة)'] });
  const page = await open('student', '/explore?topic=physics&class=sec-3-math');
  const card = (t) => page.locator('article').filter({ hasText: t.name });
  const seen = async (list) => { for (const [t, n] of list) await expect(card(t)).toHaveCount(n, { timeout: 30_000 }); };
  await seen([[old, 1], [math, 1], [track, 0]]);
  await page.goto(`${APPS.student}/explore?topic=physics&class=sec-3-science`);
  await seen([[old, 1], [math, 0], [track, 0]]);
  await page.goto(`${APPS.student}/explore?topic=physics&class=bac-3-engineering`);
  await seen([[track, 1], [old, 0], [math, 0]]);
  await page.goto(`${APPS.student}/explore?topic=physics&stage=secondary`); // the links that existed before
  await seen([[old, 1], [math, 1], [track, 1]]);
  await page.goto(`${APPS.student}/explore`);
  await seen([[old, 1]]);
  await page.getByLabel('المرحلة الدراسية', { exact: true }).last().selectOption('تالتة ثانوي');
  await seen([[old, 1], [math, 1], [track, 0]]);
});

test('30.5 a new student picks the baccalaureate track, and the guide opens on the grade of the account', async ({ open }) => {
  const teacher = await createTeacher({ published: true });
  await createOffering(teacher);
  const student = await createUser('student');
  const page = await signedIn(open, student);
  await page.goto(`${APPS.student}/teacher/${teacher.uid}`);
  await page.getByRole('button', { name: 'احجز مكانك الآن' }).click({ timeout: 30_000 });
  const save = page.locator('form').filter({ has: page.locator('#auth-gradeLevel') }).locator('button[type=submit]');
  await page.locator('#auth-displayName').fill(`${PREFIX}طالب ${uniq()}`);
  await page.locator('#auth-phone').fill(phone());
  await page.locator('#auth-gradeLevel').selectOption({ label: 'تانية ثانوي' });
  await page.locator('#auth-system').selectOption({ label: 'بكالوريا' });
  await save.click();
  expect((await db.doc(`users/${student.uid}`).get()).data()?.gradeLevel, 'the track is required').toBeUndefined();
  await page.locator('#auth-branch').selectOption({ label: 'الطب وعلوم الحياة' });
  await save.click();
  await expect.poll(async () => (await db.doc(`users/${student.uid}`).get()).data()?.gradeLevel, { timeout: 30_000 }).toBe('تانية ثانوي (بكالوريا - الطب وعلوم الحياة)');
  await page.evaluate(() => localStorage.setItem('nexora_subjects_choice', JSON.stringify({ stage: 'preparatory', grade: 'prep-1', classId: 'prep-1' })));
  await page.goto(`${APPS.student}/subjects/`);
  await expect(page.getByRole('heading', { name: 'مواد تانية ثانوي (بكالوريا - الطب وعلوم الحياة)' })).toBeVisible({ timeout: 30_000 });
  // an account from before the systems: general secondary, the branch is still to pick
  await db.doc(`users/${student.uid}`).update({ gradeLevel: 'تالتة ثانوي' });
  await page.goto(`${APPS.student}/subjects/`);
  await expect(page.getByText('اختار الشعبة عشان نعرض موادها.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'ثانوية عامة' })).toHaveAttribute('aria-pressed', 'true');
  // an address of a class wins over both
  await page.goto(`${APPS.student}/subjects/class/sec-1/`);
  await expect(page.getByRole('heading', { name: 'مواد أولى ثانوي' })).toBeVisible({ timeout: 30_000 });
});

test('30.6 a teacher keeps the old grades, adds a track, and the directory finds them there', async ({ open }) => {
  const teacher = await createTeacher({ published: true });
  const page = await open('teacher', '/?login=1');
  await loginStaff(page, teacher.email);
  await page.goto(`${APPS.teacher}/marketplace`);
  await page.getByRole('button', { name: 'إعدادات الظهور في الدليل' }).click({ timeout: 45_000 });
  const old = page.getByRole('group', { name: 'تالتة ثانوي - ثانوية عامة' }).getByRole('button', { name: 'كل الشعب' });
  await expect(old).toHaveAttribute('aria-pressed', 'true');
  const track = page.getByRole('group', { name: 'تالتة ثانوي - بكالوريا' }).getByRole('button', { name: 'الهندسة وعلوم الحاسب' });
  await track.click();
  await page.getByRole('button', { name: /حفظ/ }).first().click();
  await expect.poll(async () => (await db.doc(`public_teachers/${teacher.uid}`).get()).data().gradeLevels, { timeout: 30_000 }).toEqual(['تالتة ثانوي', 'تالتة ثانوي (بكالوريا - الهندسة وعلوم الحاسب)']);
  const visitor = await open('student', '/explore?topic=physics&class=bac-3-engineering');
  await expect(visitor.locator('article').filter({ hasText: teacher.name })).toHaveCount(1, { timeout: 30_000 });
});
