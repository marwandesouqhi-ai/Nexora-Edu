'use strict';

const REF_CREDITS = 10; // Free-commission student credits awarded to BOTH referrer and referred teacher
const REF_COL = 'teacher_referrals';
const CLAIM_COL = 'referral_claims';
const CODE_COL = 'referral_codes';

function makeReferralCode(uid) {
  const clean = String(uid || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return `REF-${clean.slice(0, 8)}`;
}

function normalizeReferralCode(raw) {
  const s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!/^REF-[A-Z0-9]{4,12}$/.test(s)) return null;
  return s;
}

function httpError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/** Ensure caller has a referral summary document & code, returning their stats. */
async function getOrCreateReferralSummary(db, { Timestamp }, callerUid, origin = 'https://teachers.nexoraedu.app') {
  if (!callerUid || typeof callerUid !== 'string') {
    throw httpError('unauthenticated', 'سجّل الدخول أولاً');
  }
  const refDoc = db.collection(REF_COL).doc(callerUid);
  const snap = await refDoc.get();
  const code = snap.exists && snap.data()?.referralCode ? snap.data().referralCode : makeReferralCode(callerUid);
  const nowMs = Date.now();

  if (!snap.exists) {
    await db.runTransaction(async (tx) => {
      const cur = await tx.get(refDoc);
      if (cur.exists) return;
      tx.set(refDoc, {
        teacherId: callerUid,
        referralCode: code,
        referredCount: 0,
        freeStudentCredits: 0,
        createdAt: Timestamp.fromMillis(nowMs),
        updatedAt: Timestamp.fromMillis(nowMs),
      });
      tx.set(db.collection(CODE_COL).doc(code), {
        teacherId: callerUid,
        referralCode: code,
        createdAt: Timestamp.fromMillis(nowMs),
      }, { merge: true });
    });
  }

  const latest = (await refDoc.get()).data() || {};
  const finalCode = latest.referralCode || code;
  const safeOrigin = /^https?:\/\//.test(String(origin)) ? String(origin).replace(/\/+$/, '') : 'https://teachers.nexoraedu.app';
  return {
    referralCode: finalCode,
    shareUrl: `${safeOrigin}/signup?ref=${encodeURIComponent(finalCode)}`,
    referredCount: Number(latest.referredCount) || 0,
    freeStudentCredits: Number(latest.freeStudentCredits) || 0,
    creditsPerReferral: REF_CREDITS,
  };
}

/** Claim a referral code once per new teacher; atomically rewards BOTH teachers with +10 free-commission credits. */
async function claimTeacherReferral(db, { FieldValue, Timestamp }, callerUid, data = {}) {
  if (!callerUid || typeof callerUid !== 'string') {
    throw httpError('unauthenticated', 'سجّل الدخول أولاً');
  }
  const code = normalizeReferralCode(data.referralCode);
  if (!code) {
    throw httpError('invalid-argument', 'كود الدعوة غير صالح');
  }

  const nowMs = Date.now();
  const claimRef = db.collection(CLAIM_COL).doc(callerUid);
  const codeRef = db.collection(CODE_COL).doc(code);

  return db.runTransaction(async (tx) => {
    const existingClaim = await tx.get(claimRef);
    if (existingClaim.exists) {
      return { ok: true, alreadyClaimed: true, creditsAwarded: 0 };
    }
    const codeSnap = await tx.get(codeRef);
    if (!codeSnap.exists) {
      throw httpError('not-found', 'كود الدعوة غير موجود');
    }
    const referrerUid = codeSnap.data()?.teacherId;
    if (!referrerUid || referrerUid === callerUid) {
      throw httpError('failed-precondition', 'لا يمكنك استخدام كود الدعوة الخاص بك');
    }

    const referrerRef = db.collection(REF_COL).doc(referrerUid);
    const calleeRef = db.collection(REF_COL).doc(callerUid);
    const calleeCode = makeReferralCode(callerUid);

    tx.set(claimRef, {
      referredTeacherId: callerUid,
      referrerTeacherId: referrerUid,
      referralCode: code,
      creditsAwardedEach: REF_CREDITS,
      claimedAt: Timestamp.fromMillis(nowMs),
    });

    tx.set(referrerRef, {
      teacherId: referrerUid,
      referralCode: code,
      referredCount: FieldValue.increment(1),
      freeStudentCredits: FieldValue.increment(REF_CREDITS),
      updatedAt: Timestamp.fromMillis(nowMs),
    }, { merge: true });

    tx.set(calleeRef, {
      teacherId: callerUid,
      referralCode: calleeCode,
      referredBy: referrerUid,
      freeStudentCredits: FieldValue.increment(REF_CREDITS),
      updatedAt: Timestamp.fromMillis(nowMs),
    }, { merge: true });

    tx.set(db.collection(CODE_COL).doc(calleeCode), {
      teacherId: callerUid,
      referralCode: calleeCode,
      createdAt: Timestamp.fromMillis(nowMs),
    }, { merge: true });

    return { ok: true, alreadyClaimed: false, creditsAwarded: REF_CREDITS, referrerTeacherId: referrerUid };
  });
}

module.exports = {
  REF_CREDITS,
  makeReferralCode,
  normalizeReferralCode,
  getOrCreateReferralSummary,
  claimTeacherReferral,
};
