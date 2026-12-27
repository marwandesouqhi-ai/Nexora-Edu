'use strict';
/**
 * Read-only check before closing `students`, `subscriptions`, `attendance` and `exam_results` to students and parents:
 * does every linked student have a student_dashboards document that they and their parents can open?
 *
 *   node scripts/check-student-dashboards.cjs <project-id>
 *
 * Nothing is written. Only document ids are printed. Exit code 1 when anything is wrong.
 * With FIRESTORE_EMULATOR_HOST set it reads the emulator; otherwise it needs an application-default login.
 */
const path = require('node:path');
const { createRequire } = require('node:module');
const fromFunctions = createRequire(path.join(__dirname, '..', 'functions', 'package.json'));
const { initializeApp } = fromFunctions('firebase-admin/app');
const { getFirestore, FieldPath } = fromFunctions('firebase-admin/firestore');
const { guardiansOf, isLinked } = require('../functions/dashboards');

const DATABASE_ID = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const PAGE = 300;

/** What is wrong with the dashboard of one linked student. The access fields are the two firestore.rules checks. */
function problemsOf(student, dashboard) {
  if (!dashboard) return ['missingDashboard'];
  const problems = [];
  if (dashboard.teacherId !== student.teacherId) problems.push('wrongTeacher');
  const guardians = Array.isArray(dashboard.guardianUids) ? dashboard.guardianUids : [];
  const studentIn = !student.studentUid || dashboard.studentUid === student.studentUid;
  if (!studentIn || !guardiansOf(student).every((uid) => guardians.includes(uid))) problems.push('missingAccountLink');
  // the parents read the same document, and the code is the student's own login
  if (dashboard.studentCode && guardiansOf(student).length) problems.push('codeShownToParent');
  return problems;
}

async function check(db) {
  const r = { scanned: 0, linked: 0, deletedSkipped: 0, ok: 0, missingDashboard: [], wrongTeacher: [], missingAccountLink: [], codeShownToParent: [] };
  let last = null;
  for (;;) {
    let page = db.collection('students').orderBy(FieldPath.documentId()).select('teacherId', 'studentUid', 'guardianUid', 'guardianUids', 'isDeleted').limit(PAGE);
    if (last) page = page.startAfter(last);
    const { docs } = await page.get();
    r.scanned += docs.length;
    const linked = docs.filter((d) => isLinked(d.data()));
    // a deleted student has no dashboard on purpose (syncDashboard in functions/dashboards.js)
    const live = linked.filter((d) => d.data().isDeleted !== true);
    r.deletedSkipped += linked.length - live.length;
    r.linked += live.length;
    if (live.length) {
      const refs = live.map((d) => db.collection('student_dashboards').doc(d.id));
      const dashboards = await db.getAll(...refs, { fieldMask: ['teacherId', 'studentUid', 'guardianUids', 'studentCode'] });
      live.forEach((d, i) => {
        const problems = problemsOf(d.data(), dashboards[i].exists ? dashboards[i].data() : null);
        if (!problems.length) r.ok += 1;
        for (const p of problems) r[p].push(d.id);
      });
    }
    if (docs.length < PAGE) break;
    last = docs[docs.length - 1].id;
  }
  const owners = await db.collection('platform_owners').select().limit(20).get();
  return { ...r, owners: owners.docs.map((d) => d.id) };
}

const openDatabase = (project) => getFirestore(initializeApp({ projectId: project }), DATABASE_ID);
function describe(project) {
  const emulator = process.env.FIRESTORE_EMULATOR_HOST;
  return `Project:  ${project}\nDatabase: ${DATABASE_ID}\nSource:   ${emulator ? `emulator ${emulator}` : 'PRODUCTION'}`;
}

async function main() {
  const project = process.argv[2];
  if (!project || project.startsWith('-')) {
    console.error('Usage: node scripts/check-student-dashboards.cjs <project-id>');
    return 1;
  }
  console.log(`${describe(project)}\nMode:     read only\n`);
  const r = await check(openDatabase(project));

  console.log(`Students scanned:         ${r.scanned}`);
  console.log(`Linked students:          ${r.linked}`);
  console.log(`Deleted, linked, skipped: ${r.deletedSkipped}`);
  console.log(`OK:                       ${r.ok}`);
  for (const [label, ids] of [['Missing dashboard', r.missingDashboard], ['Wrong teacher', r.wrongTeacher], ['Missing account link', r.missingAccountLink], ['Code shown to a parent', r.codeShownToParent]]) {
    console.log(`${`${label}:`.padEnd(25)} ${ids.length}`);
    for (const id of ids) console.log(`    ${id}`);
  }
  console.log(`Platform owners:          ${r.owners.length}`);
  for (const id of r.owners) console.log(`    ${id}`);

  const failed = r.ok !== r.linked || !r.owners.length;
  console.log(`\n${failed ? 'PROBLEMS FOUND' : 'ALL GOOD'}`);
  return failed ? 1 : 0;
}

module.exports = { check, openDatabase, describe };

if (require.main === module) {
  main().then(
    (code) => { process.exitCode = code; },
    (e) => {
      console.error('Check failed:', e?.code || e?.name || 'unknown error');
      process.exitCode = 1;
    }
  );
}
