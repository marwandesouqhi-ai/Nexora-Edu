'use strict';
/**
 * One-off repairs of stored data. Without --apply nothing is written: it only prints what is wrong.
 *
 *   node functions/tools/repair-student-data.js counters            compare each teacher's counters with their students
 *   node functions/tools/repair-student-data.js counters --apply    and write the right numbers
 *   node functions/tools/repair-student-data.js links [--apply]     take unlinked accounts off old records
 *
 * Runs against production only with --project <id> and an application-default login; otherwise it needs
 * FIRESTORE_EMULATOR_HOST. Names and phones are never printed.
 */
const { allDocs } = require('../paging');

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const COPIES = ['subscriptions', 'attendance', 'exam_results', 'homework_submissions', 'exam_attempts']; // as in magicLinks.js

/** `activeStudentsCount`, `totalExpectedMonthlyFee` and the workspace's `studentsCount` count active students only. */
async function recountStudents(db, { apply = false, log = () => {} } = {}) {
  const [students, workspaces] = await Promise.all([allDocs(db.collection('students')), allDocs(db.collection('teacher_workspaces'))]);
  const right = new Map(workspaces.filter((w) => w.data().ownerUid).map((w) => [w.data().ownerUid, { count: 0, fee: 0, ws: w }]));
  for (const d of students) {
    const s = d.data();
    if (s.isDeleted === true || s.status === 'INACTIVE' || !s.teacherId) continue;
    const t = right.get(s.teacherId) || { count: 0, fee: 0, ws: null };
    t.count += 1;
    t.fee = round2(t.fee + round2(s.monthlyFee));
    right.set(s.teacherId, t);
  }
  const changes = [];
  for (const [teacherId, { count, fee, ws }] of right) {
    const ref = db.collection('workspace_summaries').doc(teacherId);
    const sum = (await ref.get()).data() || {};
    const before = { count: Number(sum.activeStudentsCount) || 0, fee: round2(sum.totalExpectedMonthlyFee), workspace: ws ? Number(ws.data().studentsCount) || 0 : null };
    if (before.count === count && before.fee === fee && (before.workspace === null || before.workspace === count)) continue;
    changes.push({ teacherId, before, after: { count, fee } });
    log(`${teacherId}: طلاب ${before.count} (المساحة ${before.workspace ?? '-'}) ← ${count}، اشتراكات ${before.fee} ← ${fee}`);
    if (!apply) continue;
    const batch = db.batch();
    batch.set(ref, { teacherId, activeStudentsCount: count, totalExpectedMonthlyFee: fee }, { merge: true });
    if (ws) batch.update(ws.ref, { studentsCount: count });
    await batch.commit();
  }
  return changes;
}

/** Records that still carry the account of a student or guardian who was unlinked before unlinking cleared them. */
async function clearOldLinks(db, { apply = false, log = () => {} } = {}) {
  const linked = new Map();
  for (const d of await allDocs(db.collection('students'))) {
    const s = d.data();
    linked.set(d.id, { studentUid: new Set([s.studentUid]), guardianUid: new Set([s.guardianUid, ...(Array.isArray(s.guardianUids) ? s.guardianUids : [])]) });
  }
  const changes = [];
  for (const col of COPIES) {
    for (const d of await allDocs(db.collection(col))) {
      const r = d.data();
      const owner = linked.get(r.studentId);
      if (!owner) continue; // the student record itself is gone: not this script's business
      const patch = {};
      for (const f of ['studentUid', 'guardianUid']) if (r[f] && !owner[f].has(r[f])) patch[f] = null;
      if (Object.keys(patch).length) changes.push({ ref: d.ref, patch });
    }
    log(`${col}: ${changes.filter((c) => c.ref.parent.id === col).length} سجل لسه عليه حساب اتفك ربطه`);
  }
  for (let i = 0; apply && i < changes.length; i += 400) {
    const batch = db.batch();
    for (const { ref, patch } of changes.slice(i, i + 400)) batch.update(ref, patch);
    await batch.commit();
  }
  return changes;
}

module.exports = { recountStudents, clearOldLinks };

if (require.main === module) {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const project = args.includes('--project') ? args[args.indexOf('--project') + 1] : null;
  const job = { counters: recountStudents, links: clearOldLinks }[args[0]];
  if (!job || (!project && !process.env.FIRESTORE_EMULATOR_HOST)) {
    console.error('الاستخدام: node functions/tools/repair-student-data.js counters|links [--apply] --project <project-id>');
    process.exit(1);
  }
  const { initializeApp } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  const db = getFirestore(initializeApp({ projectId: project || 'demo-nexora' }), process.env.FIRESTORE_DATABASE_ID || 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633');
  console.log(apply ? 'تنفيذ فعلي' : 'تجربة بس: مفيش أي كتابة');
  job(db, { apply, log: console.log })
    .then((c) => console.log(c.length ? `${apply ? 'اتصلح' : 'محتاج يتصلح'}: ${c.length}` : 'كله مظبوط'))
    .catch((e) => {
      console.error('فشل:', e?.code || e?.message);
      process.exit(1);
    });
}
