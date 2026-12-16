'use strict';
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { onDocumentWritten, onDocumentCreated } = require('firebase-functions/v2/firestore');
const { setGlobalOptions } = require('firebase-functions/v2');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineString } = require('firebase-functions/params');
const U = require('./usage');
const P = require('./portal');
const B = require('./broadcast');

const DATABASE_ID = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const REGION = 'europe-west2'; // same location as the Firestore database
// Optional: BigQuery billing-export table (project.dataset.table) to show the REAL invoice instead of an estimate.
const BILLING_EXPORT_TABLE = defineString('BILLING_EXPORT_TABLE', { default: '' });

setGlobalOptions({ region: REGION, maxInstances: 10 });
initializeApp();
const db = getFirestore(DATABASE_ID);

const opts = (document) => ({ document, database: DATABASE_ID, region: REGION });

/** Owner broadcast -> Web Push to teachers / assistants (works even when the web app is closed). */
exports.broadcastOnMessageCreated = onDocumentCreated(
  { document: 'broadcast_messages/{messageId}', database: DATABASE_ID, region: REGION, timeoutSeconds: 300 },
  async (event) => {
    await B.handleBroadcast(db, event.data);
  }
);

/** Student created / edited (incl. phone change) / deleted. */
exports.portalOnStudentWritten = onDocumentWritten(opts('students/{studentId}'), async (event) => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  await P.syncStudent(db, event.params.studentId, before, after);
});

/** Attendance written by Android or web. */
exports.portalOnAttendanceWritten = onDocumentWritten(opts('attendance/{id}'), async (event) => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  const ref = after || before;
  if (!ref) return;
  const key = `attendance.${ref.dateKey}`;
  await P.patchStudentCards(db, ref.studentId, { [key]: after ? P.attEntry(after) : FieldValue.delete() });
});

/** Monthly subscription payment written by Android or web. */
exports.portalOnSubscriptionWritten = onDocumentWritten(opts('subscriptions/{id}'), async (event) => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  const ref = after || before;
  if (!ref) return;
  const key = `subs.${ref.monthKey}`;
  await P.patchStudentCards(db, ref.studentId, { [key]: after ? P.subEntry(after) : FieldValue.delete() });
});

/** Exam grade written by Android or web. */
exports.portalOnExamWritten = onDocumentWritten(opts('exam_results/{id}'), async (event) => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  const ref = after || before;
  if (!ref) return;
  const key = `exams.${event.params.id}`;
  await P.patchStudentCards(db, ref.studentId, { [key]: after ? P.examEntry(after) : FieldValue.delete() });
});

/** Owner-only: Firestore usage (Cloud Monitoring) + cost estimate / real bill (BigQuery export, if configured). */
exports.platformUsage = onCall({ region: REGION, timeoutSeconds: 60 }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError('permission-denied', 'owner only');
  }
  const [ownerSnap, userSnap, teamSnap] = await Promise.all([
    db.collection('platform_owners').doc(uid).get(),
    db.collection('users').doc(uid).get(),
    db.collection('admin_team').doc(uid).get(),
  ]);
  const isOwner = ownerSnap.exists || userSnap.data()?.accountMode === 'PLATFORM_OWNER';
  const isStatusStaff =
    teamSnap.exists &&
    teamSnap.data()?.active === true &&
    teamSnap.data()?.permissions?.canViewStatus === true;
  if (!isOwner && !isStatusStaff) {
    throw new HttpsError('permission-denied', 'owner only');
  }
  const project = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT;
  try {
    return await U.collectUsage({
      request: U.googleRequest(),
      project,
      databaseId: DATABASE_ID,
      rates: request.data?.rates,
      billingTable: BILLING_EXPORT_TABLE.value(),
    });
  } catch (e) {
    const status = e?.response?.status || e?.code;
    const msg = e?.response?.data?.error?.message || e?.message || 'failed';
    throw new HttpsError(status === 403 || status === 401 ? 'permission-denied' : 'internal', String(msg).slice(0, 300));
  }
});
