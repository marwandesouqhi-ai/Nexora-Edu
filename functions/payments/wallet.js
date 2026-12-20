'use strict';

/**
 * Teacher Wallet & Admin Payout Settlement Engine (Nexora EDU).
 *
 * Business Logic:
 * - Fixed platform fee: 15 EGP per paid student (unless overridden by `platform_settings/marketplace`).
 * - Example: 300 EGP subscription -> 15 EGP platformFee -> 285 EGP teacherNetAmount.
 * - Payout lifecycle: 'unpaid' -> 'requested' -> 'settled'.
 * - All balance updates & settlement transitions run exclusively via Admin SDK transactions.
 */

const FLAT_PLATFORM_FEE_EGP = 15;

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function makeErr(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function computeSplit(subscriptionAmount, flatFee = FLAT_PLATFORM_FEE_EGP) {
  const sub = Math.max(0, round2(subscriptionAmount));
  const fee = round2(Math.min(sub, Math.max(0, Number(flatFee))));
  const teacherNetAmount = round2(Math.max(0, sub - fee));
  return {
    subscriptionAmount: sub,
    platformFee: fee,
    teacherNetAmount,
  };
}

/**
 * Teacher requests a payout of their available net walletBalance.
 * Atomic transaction:
 * 1) Checks `teacher_wallets/{teacherId}.walletBalance > 0`.
 * 2) Prevents duplicate active `'requested'` payout for the same teacher.
 * 3) Creates `payout_requests/{id}` with status `'requested'`.
 * 4) Transitions up to 100 `unpaid` transactions of this teacher to `'requested'`.
 */
async function requestWalletPayout(
  db,
  { FieldValue },
  uid,
  { method = 'INSTAPAY', destination = '', note = '' } = {}
) {
  if (!uid) throw makeErr('unauthenticated', 'سجّل الدخول أولاً');
  const dest = String(destination || '').trim().slice(0, 120);
  if (dest.length < 5) {
    throw makeErr('invalid-argument', 'أدخل بيانات التحويل (رقم المحفظة / InstaPay / الحساب البنكي)');
  }
  const safeMethod = ['INSTAPAY', 'WALLET', 'BANK_TRANSFER'].includes(String(method).toUpperCase())
    ? String(method).toUpperCase()
    : 'INSTAPAY';

  const walletRef = db.collection('teacher_wallets').doc(String(uid));
  const teacherRef = db.collection('public_teachers').doc(String(uid));
  const payoutRef = db.collection('payout_requests').doc();

  return db.runTransaction(async (tx) => {
    const [walletSnap, teacherSnap, existingReqSnap, unpaidTxSnap] = await Promise.all([
      tx.get(walletRef),
      tx.get(teacherRef),
      tx.get(
        db
          .collection('payout_requests')
          .where('teacherId', '==', String(uid))
          .where('status', '==', 'requested')
          .limit(1)
      ),
      tx.get(
        db
          .collection('transactions')
          .where('teacherId', '==', String(uid))
          .where('payoutStatus', '==', 'unpaid')
          .where('status', '==', 'paid')
          .limit(100)
      ),
    ]);

    if (!existingReqSnap.empty) {
      throw makeErr('failed-precondition', 'لديك طلب تسوية قيد المراجعة بالفعل. انتظر تحويله أولاً.');
    }

    const w = walletSnap.exists ? walletSnap.data() || {} : {};
    const available = round2(w.walletBalance || 0);
    if (available <= 0) {
      throw makeErr('failed-precondition', 'لا يوجد رصيد متاح للتسوية حالياً');
    }

    const teacherName = teacherSnap.exists ? String(teacherSnap.data()?.displayName || '') : '';
    const txIds = unpaidTxSnap.docs.map((d) => d.id);

    tx.set(payoutRef, {
      payoutId: payoutRef.id,
      teacherId: String(uid),
      teacherName,
      amount: available,
      grossRevenueSnapshot: round2(w.grossRevenue || 0),
      totalPlatformFeeSnapshot: round2(w.totalPlatformFee || 0),
      paidStudentsCountSnapshot: Number(w.paidStudentsCount || 0),
      method: safeMethod,
      destination: dest,
      note: String(note || '').trim().slice(0, 300),
      status: 'requested',
      transactionIds: txIds,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    for (const docSnap of unpaidTxSnap.docs) {
      tx.update(docSnap.ref, {
        payoutStatus: 'requested',
        payoutId: payoutRef.id,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    return {
      ok: true,
      payoutId: payoutRef.id,
      amount: available,
      status: 'requested',
      linkedTransactions: txIds.length,
    };
  });
}

/**
 * Owner / billing admin confirms bank/InstaPay/wallet transfer and settles a teacher payout.
 * Atomic `runTransaction`:
 * 1) Verifies caller is Platform Owner or admin with `canManageBilling`.
 * 2) Transitions payout request to `'settled'` with `transferRef` & `settledAt`.
 * 3) Transitions linked `unpaid`/`requested` transactions to `'settled'`.
 * 4) Atomically decrements `walletBalance` and increments `totalPaidOut` on `teacher_wallets/{teacherId}`.
 */
async function settleTeacherPayout(
  db,
  { FieldValue },
  callerUid,
  { payoutId, teacherId, transferRef = '', adminNote = '' } = {}
) {
  if (!callerUid) throw makeErr('unauthenticated', 'سجّل الدخول أولاً');

  const [ownerSnap, teamSnap] = await Promise.all([
    db.collection('platform_owners').doc(String(callerUid)).get(),
    db.collection('admin_team').doc(String(callerUid)).get(),
  ]);
  const isAuthorized =
    ownerSnap.exists ||
    (teamSnap.exists &&
      teamSnap.data()?.active === true &&
      teamSnap.data()?.permissions?.canManageBilling === true);
  if (!isAuthorized) {
    throw makeErr('permission-denied', 'تأكيد التسوية متاح لمالك المنصة أو مسؤول الفواتير فقط');
  }

  const refStr = String(transferRef || '').trim().slice(0, 120);
  if (refStr.length < 3) {
    throw makeErr('invalid-argument', 'أدخل رقم مرجع التحويل البنكي / InstaPay / المحفظة');
  }

  if (!payoutId && !teacherId) {
    throw makeErr('invalid-argument', 'حدد طلب التسوية أو المدرس');
  }

  return db.runTransaction(async (tx) => {
    let pRef = null;
    let pData = null;
    let targetTeacherId = teacherId ? String(teacherId).trim() : '';

    if (payoutId) {
      pRef = db.collection('payout_requests').doc(String(payoutId).trim());
      const pSnap = await tx.get(pRef);
      if (!pSnap.exists) throw makeErr('not-found', 'طلب التسوية غير موجود');
      pData = pSnap.data() || {};
      if (pData.status === 'settled' || pData.status === 'PAID') {
        return { ok: true, duplicate: true, payoutId: pSnap.id, status: 'settled' };
      }
      targetTeacherId = String(pData.teacherId || targetTeacherId);
    }

    if (!targetTeacherId) {
      throw makeErr('invalid-argument', 'تعذر تحديد المدرس المرتبط بالتسوية');
    }

    const walletRef = db.collection('teacher_wallets').doc(targetTeacherId);
    const walletSnap = await tx.get(walletRef);
    const w = walletSnap.exists ? walletSnap.data() || {} : {};
    const available = round2(w.walletBalance || 0);
    const settleAmount = round2(pData?.amount || available);

    if (settleAmount <= 0) {
      throw makeErr('failed-precondition', 'لا يوجد مبلغ متاح للتسوية');
    }
    if (settleAmount > available + 0.01) {
      throw makeErr('failed-precondition', `رصيد المحفظة الحالي (${available}) أقل من مبلغ التسوية (${settleAmount})`);
    }

    // Fetch unpaid/requested transactions for this teacher (before any writes!)
    const txSnap = await tx.get(
      db
        .collection('transactions')
        .where('teacherId', '==', targetTeacherId)
        .where('status', '==', 'paid')
        .limit(200)
    );
    const toSettle = txSnap.docs.filter((d) => {
      const ps = d.data()?.payoutStatus;
      return ps === 'unpaid' || ps === 'requested';
    });

    // 1) Mark payout_request as settled (or create direct settlement record)
    const outPayoutRef = pRef || db.collection('payout_requests').doc();
    if (pRef) {
      tx.update(pRef, {
        status: 'settled',
        transferRef: refStr,
        adminNote: String(adminNote || '').trim().slice(0, 300),
        settledBy: String(callerUid),
        settledAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      tx.set(outPayoutRef, {
        payoutId: outPayoutRef.id,
        teacherId: targetTeacherId,
        amount: settleAmount,
        method: 'DIRECT',
        status: 'settled',
        transferRef: refStr,
        adminNote: String(adminNote || '').trim().slice(0, 300),
        settledBy: String(callerUid),
        settledAt: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    // 2) Mark linked transactions as settled
    for (const d of toSettle) {
      tx.update(d.ref, {
        payoutStatus: 'settled',
        transferRef: refStr,
        payoutId: outPayoutRef.id,
        settledAt: FieldValue.serverTimestamp(),
      });
    }

    // 3) Atomically decrement walletBalance & increment totalPaidOut
    tx.set(
      walletRef,
      {
        teacherId: targetTeacherId,
        walletBalance: FieldValue.increment(-settleAmount),
        totalPaidOut: FieldValue.increment(settleAmount),
        lastSettledAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    return {
      ok: true,
      duplicate: false,
      payoutId: outPayoutRef.id,
      teacherId: targetTeacherId,
      settledAmount: settleAmount,
      settledTransactions: toSettle.length,
      status: 'settled',
    };
  });
}

module.exports = {
  FLAT_PLATFORM_FEE_EGP,
  computeSplit,
  requestWalletPayout,
  settleTeacherPayout,
};
