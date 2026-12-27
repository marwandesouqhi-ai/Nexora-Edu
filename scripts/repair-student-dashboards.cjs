'use strict';
/**
 * Builds again the student_dashboards documents that scripts/check-student-dashboards.cjs reports, with the same code
 * the server uses (build in functions/dashboards.js). Without --apply nothing is written: it only lists them.
 *
 *   node scripts/repair-student-dashboards.cjs <project-id>
 *   node scripts/repair-student-dashboards.cjs <project-id> --apply
 *
 * Writes to student_dashboards only. Only document ids and counts are printed.
 */
const { check, openDatabase, describe } = require('./check-student-dashboards.cjs');
const { build, isLinked } = require('../functions/dashboards');

async function main() {
  const [project, flag] = process.argv.slice(2);
  if (!project || project.startsWith('-') || (flag && flag !== '--apply')) {
    console.error('Usage: node scripts/repair-student-dashboards.cjs <project-id> [--apply]');
    return 1;
  }
  const apply = flag === '--apply';
  console.log(`${describe(project)}\nMode:     ${apply ? 'APPLY' : 'dry run, nothing is written'}\n`);
  const db = openDatabase(project);
  const r = await check(db);
  const ids = Array.from(new Set([...r.missingDashboard, ...r.wrongTeacher, ...r.missingAccountLink, ...r.codeShownToParent]));
  let built = 0;
  for (const id of ids) {
    const student = (await db.collection('students').doc(id).get()).data();
    if (!student || student.isDeleted === true || !isLinked(student)) continue; // changed since the check
    const counts = await Promise.all(
      ['subscriptions', 'attendance', 'exam_results'].map(async (col) =>
        `${col} ${(await db.collection(col).where('teacherId', '==', student.teacherId).where('studentId', '==', id).count().get()).data().count}`)
    );
    console.log(`${apply ? 'building' : 'would build'} student_dashboards/${id}  (${counts.join(', ')})`);
    if (!apply) continue;
    await build(db, id, student);
    built += 1;
  }
  console.log(`\nNeed repair: ${ids.length}, built: ${built}`);
  return 0;
}

main().then(
  (code) => { process.exitCode = code; },
  (e) => {
    console.error('Repair failed:', e?.code || e?.name || 'unknown error');
    process.exitCode = 1;
  }
);
