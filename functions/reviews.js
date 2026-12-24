'use strict';

/**
 * Teacher Ratings & Reviews Engine for Nexora EDU.
 *
 * Security & data integrity:
 * - Only students with a real `paid` or `expired` enrollment in `enrollments`
 *   with that teacher can submit/edit a review.
 * - One review per `(teacherId, studentId)` enforced by document ID `studentId`
 *   at `teachers/{teacherId}/reviews/{studentId}`.
 * - Privacy: stores shortened name (e.g., "أحمد محمد علي" -> "أحمد م.").
 * - Aggregate counters (`averageRating`, `ratingsCount`, `ratingsSum`) are
 *   maintained atomically via `runTransaction` in `onReviewWritten` on both
 *   `teachers/{teacherId}` and `public_teachers/{teacherId}` (if present),
 *   so search cards display ratings with ZERO extra Firestore reads.
 */

const MAX_COMMENT_LENGTH = 400;

function makeErr(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/** Shorten full student name for public review privacy ("أحمد محمد علي" -> "أحمد م."). */
function shortenStudentName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'طالب مشترك';
  if (parts.length === 1) return parts[0].slice(0, 32);
  const first = parts[0].slice(0, 32);
  const secondInitial = parts[1].charAt(0);
  return `${first} ${secondInitial}.`;
}

function validateReviewInput({ teacherId, rating, comment }) {
  const tId = String(teacherId || '').trim();
  if (!tId || tId.length > 128) {
    throw makeErr('invalid-argument', 'معرّف المدرس غير صالح');
  }
  const numRating = Number(rating);
  if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
    throw makeErr('invalid-argument', 'التقييم يجب أن يكون رقماً صحيحاً بين 1 و 5');
  }
  const cleanComment = String(comment || '').trim();
  if (cleanComment.length > MAX_COMMENT_LENGTH) {
    throw makeErr('invalid-argument', `التعليق يجب ألا يتجاوز ${MAX_COMMENT_LENGTH} حرف`);
  }
  return { teacherId: tId, rating: numRating, comment: cleanComment };
}

async function hasEligibleEnrollment(db, studentId, teacherId) {
  const snap = await db
    .collection('enrollments')
    .where('studentId', '==', String(studentId))
    .where('teacherId', '==', String(teacherId))
    .limit(10)
    .get();
  for (const docSnap of snap.docs) {
    const status = docSnap.data()?.status;
    if (status === 'paid' || status === 'active' || status === 'expired') {
      return { eligible: true, studentName: docSnap.data()?.studentName || '' };
    }
  }
  return { eligible: false, studentName: '' };
}

/**
 * Callable handler: verifies authenticated student has a `paid` or `expired`
 * enrollment with `teacherId`, then creates or updates their single review doc.
 */
async function submitTeacherReview(db, { FieldValue }, uid, input = {}) {
  if (!uid) throw makeErr('unauthenticated', 'سجّل الدخول أولاً لإضافة تقييم');
  const { teacherId, rating, comment } = validateReviewInput(input);

  const check = await hasEligibleEnrollment(db, uid, teacherId);
  if (!check.eligible) {
    throw makeErr(
      'permission-denied',
      'التقييم متاح فقط للطلاب المشتركين فعلياً مع هذا المدرس'
    );
  }

  let rawName = check.studentName;
  if (!rawName) {
    const uSnap = await db.collection('users').doc(String(uid)).get().catch(() => null);
    if (uSnap?.exists) rawName = uSnap.data()?.displayName || '';
  }
  const studentName = shortenStudentName(rawName);

  const reviewRef = db
    .collection('teachers')
    .doc(teacherId)
    .collection('reviews')
    .doc(String(uid));

  const existing = await reviewRef.get();
  const isUpdate = existing.exists;

  const data = {
    studentId: String(uid),
    studentName,
    teacherId,
    rating,
    comment,
    updatedAt: FieldValue.serverTimestamp(),
  };

  if (!isUpdate) {
    await reviewRef.set({
      ...data,
      createdAt: FieldValue.serverTimestamp(),
    });
  } else {
    await reviewRef.update(data);
  }

  return {
    ok: true,
    updated: isUpdate,
    teacherId,
    studentId: String(uid),
    studentName,
    rating,
    comment,
  };
}

/**
 * Atomic trigger handler for `teachers/{teacherId}/reviews/{studentId}`.
 * Maintains `ratingsCount`, `ratingsSum`, and `averageRating` on BOTH
 * `teachers/{teacherId}` and (if it exists) `public_teachers/{teacherId}`.
 */
async function applyReviewAggregate(db, { FieldValue }, teacherId, beforeData, afterData) {
  const beforeRating = beforeData && Number.isFinite(Number(beforeData.rating)) ? Number(beforeData.rating) : null;
  const afterRating = afterData && Number.isFinite(Number(afterData.rating)) ? Number(afterData.rating) : null;

  let countDelta = 0;
  let sumDelta = 0;

  if (beforeRating === null && afterRating !== null) {
    // Created
    countDelta = 1;
    sumDelta = afterRating;
  } else if (beforeRating !== null && afterRating !== null) {
    // Updated
    countDelta = 0;
    sumDelta = afterRating - beforeRating;
  } else if (beforeRating !== null && afterRating === null) {
    // Deleted
    countDelta = -1;
    sumDelta = -beforeRating;
  } else {
    return { updated: false };
  }

  if (countDelta === 0 && sumDelta === 0) {
    return { updated: false };
  }

  const teacherRef = db.collection('teachers').doc(String(teacherId));
  const publicRef = db.collection('public_teachers').doc(String(teacherId));

  return db.runTransaction(async (tx) => {
    const [teacherSnap, publicSnap] = await Promise.all([tx.get(teacherRef), tx.get(publicRef)]);
    const cur = teacherSnap.exists ? teacherSnap.data() || {} : {};
    const curCount = Number(cur.ratingsCount || 0);
    const curSum = Number(cur.ratingsSum || 0);

    const nextCount = Math.max(0, curCount + countDelta);
    const nextSum = Math.max(0, curSum + sumDelta);
    const averageRating = nextCount > 0 ? Number((nextSum / nextCount).toFixed(1)) : 0;

    const patch = {
      averageRating,
      ratingsCount: nextCount,
      ratingsSum: nextSum,
      updatedAt: FieldValue.serverTimestamp(),
    };

    tx.set(teacherRef, patch, { merge: true });
    if (publicSnap.exists) {
      tx.update(publicRef, {
        averageRating,
        ratingsCount: nextCount,
        ratingsSum: nextSum,
      });
    }

    return { updated: true, averageRating, ratingsCount: nextCount, ratingsSum: nextSum };
  });
}

module.exports = {
  MAX_COMMENT_LENGTH,
  shortenStudentName,
  validateReviewInput,
  submitTeacherReview,
  applyReviewAggregate,
};
