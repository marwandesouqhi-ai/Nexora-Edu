// Nightly smoke test on the Firebase emulators (never touches the real project).
// Run inside `firebase emulators:exec --only auth,firestore --project demo-nexora`, with both apps
// already built using VITE_USE_EMULATORS=true into dist.
import { spawn, spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run this inside the Firestore emulator.');
const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const PW = 'Demo!2345';
const TEACHER = 'smoke.teacher@nexora.test';
const OWNER = 'smoke.owner@nexora.test';
const APPS = { teacher: ['web-teacher', 5183], admin: ['web-admin', 5184] };

initializeApp({ projectId: 'demo-nexora' });
const db = getFirestore(DB);
const servers = [];
const failures = [];
const step = async (name, fn) => {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`FAIL ${name}: ${String(e.message).split('\n')[0]}`);
  }
};

async function serve(name) {
  const [dir, port] = APPS[name];
  const child = spawn('npx', ['vite', 'preview', '--outDir', 'dist', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: dir, shell: true, stdio: 'ignore' });
  servers.push(child);
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${name} preview did not start`);
}

function watch(page, errors) {
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 160)}`); });
}

async function main() {
  const owner = await getAuth().createUser({ email: OWNER, password: PW, emailVerified: true });
  await db.doc(`platform_owners/${owner.uid}`).set({ seeded: true });
  await db.doc('platform_plans/starter').set({ name: 'Starter', active: true, maxStudents: 100, maxAssistants: 1, durationDays: 30, dailyLimits: { students: 50, attendance: 60, payments: 30, examResults: 60 }, features: {} });
  await serve('teacher');
  await serve('admin');
  const browser = await chromium.launch(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {});
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'ar-EG' });
  const errors = [];

  const t = await ctx.newPage();
  watch(t, errors);
  await step('teacher: sign up', async () => {
    await t.goto('http://127.0.0.1:5183');
    await t.getByRole('button', { name: 'حساب معلم مجاني' }).click();
    await t.locator('#signup-fullname').fill('مدرس الاختبار');
    await t.locator('#signup-subject').fill('فيزياء');
    await t.locator('#signup-stage').fill('الثانوية العامة');
    await t.locator('input[type=tel]').first().fill('01000000100');
    await t.locator('input[type=email]').last().fill(TEACHER);
    for (const f of await t.locator('input[type=password]').all()) await f.fill(PW);
    await t.locator('button[type=submit]').click();
    await t.getByRole('button', { name: 'إضافة طالب' }).first().waitFor({ timeout: 30000 });
  });
  await step('teacher: unlock QR and add students', async () => {
    const u = (await db.collection('users').where('email', '==', TEACHER).get()).docs[0];
    const ws = (await db.collection('teacher_workspaces').where('ownerUid', '==', u.id).get()).docs[0];
    await ws.ref.update({ planId: 'plus-monthly', subscriptionStatus: 'active', planMaxStudents: 1000, planFeatures: { qrAttendance: true, examsModule: true, financialReports: true } });
    for (let i = 0; i < 3; i++) {
      await t.getByRole('button', { name: 'إضافة طالب' }).first().click();
      const d = t.locator('div.fixed.inset-0').last();
      const v = [`طالب ${i + 1}`, `0100000${1001 + i}`, `0110000${1001 + i}`, 'الثالث الثانوي', 'أ', '300'];
      const inputs = d.locator('input');
      for (let k = 0; k < v.length; k++) await inputs.nth(k).fill(v[k]);
      await d.getByRole('button', { name: /حفظ/ }).click();
      await d.getByRole('button', { name: /حفظ/ }).waitFor({ state: 'detached' });
    }
  });
  await step('teacher: dashboard chart renders', async () => {
    await t.locator('svg.recharts-surface').first().waitFor({ timeout: 20000 });
  });
  await step('teacher: finance pie renders', async () => {
    await t.getByRole('button', { name: 'الاشتراكات والمالية' }).first().click();
    await t.locator('svg.recharts-surface').first().waitFor({ timeout: 20000 });
  });
  await step('teacher: QR scanner opens', async () => {
    await t.getByRole('button', { name: /QR/ }).first().click();
    await t.getByText('ماسح QR للحضور والانصراف').waitFor({ timeout: 20000 });
  });

  const a = await ctx.newPage();
  watch(a, errors);
  await step('admin: owner sign in and overview charts', async () => {
    await a.goto('http://127.0.0.1:5184');
    await a.locator('input[type=email]').first().fill(OWNER);
    await a.locator('input[type=password]').first().fill(PW);
    await a.locator('button[type=submit]').click();
    await a.locator('svg.recharts-surface').first().waitFor({ timeout: 30000 });
  });
  await step('admin: automations page loads and a switch saves', async () => {
    await a.getByRole('button', { name: 'الأوتوميشن' }).first().click();
    await a.getByRole('heading', { name: 'الأوتوميشن' }).waitFor({ timeout: 20000 });
    await a.getByRole('button', { name: /^فحص الأمان/ }).first().click();
    const sw = a.getByRole('switch', { name: /فحص الأمان/ });
    await sw.click();
    await a.waitForFunction(() => document.querySelector('[role=switch]')?.getAttribute('aria-checked') === 'true', null, { timeout: 15000 });
    let stored = false;
    for (let i = 0; i < 20 && !stored; i++) {
      stored = (await db.doc('platform_automations/security').get()).data()?.enabled === true;
      if (!stored) await new Promise((r) => setTimeout(r, 500));
    }
    if (!stored) throw new Error('switch was not stored');
  });
  await step('admin: teacher preview opens', async () => {
    await a.getByRole('button', { name: 'إدارة المدرسين والسناتر' }).first().click();
    await a.getByRole('button', { name: 'معاينة' }).first().click();
    await a.locator('svg.recharts-surface').first().waitFor({ timeout: 20000 });
  });
  await step('admin: teacher preview is read-only', async () => {
    await a.getByText('للقراءة فقط', { exact: false }).first().waitFor({ timeout: 10000 });
    const dialogs = [];
    a.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });
    await a.getByText('كشف الحضور السريع').first().click();
    await a.waitForTimeout(1500);
    await a.getByRole('button', { name: 'حاضر', exact: true }).first().click({ timeout: 10000 });
    await a.waitForTimeout(1500);
    if (!dialogs.some((m) => m.includes('للقراءة فقط'))) throw new Error('write was not blocked: ' + JSON.stringify(dialogs));
  });

  await step('no browser errors', async () => {
    const real = errors.filter((e) => !/favicon|ERR_ABORTED|Failed to load resource|وضع المعاينة للقراءة فقط/.test(e));
    if (real.length) throw new Error(real.slice(0, 3).join(' | '));
  });
  await browser.close();
}

try {
  await main();
} catch (e) {
  failures.push('setup');
  console.log('FAIL setup:', e.message);
} finally {
  for (const s of servers) {
    try { process.platform === 'win32' ? spawnSync('taskkill', ['/pid', String(s.pid), '/T', '/F']) : s.kill('SIGTERM'); } catch { /* already gone */ }
  }
}
console.log(failures.length ? `\n${failures.length} step(s) failed: ${failures.join(', ')}` : '\nAll smoke steps passed.');
process.exit(failures.length ? 1 : 0);
