'use strict';

/**
 * Teacher Wallet & Admin Payout Settlement Engine (Nexora EDU).
 *
 * Two withdrawals exist on purpose, because the money comes from two places:
 * - here, money the online gateways collected (`transactions` + `teacher_wallets`): 'requested' -> 'settled';
 * - marketplace.js, directory requests paid by transfer to the platform (`enrollment_requests`): 'PENDING' -> 'PAID'.
 * Both sit in `payout_requests`; each side settles only its own statuses, so one balance never pays the other's request.
 */

/** Transactions moved in one Firestore transaction; the rest stay in the balance for the next request. */
const MAX_LINKED = 400;

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function makeErr(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/** What this batch of transactions is worth: the whole balance when it holds all of them. */
function amountOf(docs, available) {
  if (docs.length < MAX_LINKED) return available;
  return Math.min(available, round2(docs.reduce((sum, d) => sum + Number(d.data()?.teacherNetAmount || 0), 0)));
}

/**
 * Teacher requests a payout of their available net walletBalance.
 * Atomic transaction:
 * 1) Checks `teacher_wallets/{teacherId}.walletBalance > 0`.
 * 2) Prevents duplicate active `'requested'` payout for the same teacher.
 * 3) Creates `payout_requests/{id}` with status `'requested'`.
 * 4) Transitions up to MAX_LINKED `unpaid` transactions of this teacher to `'requested'`.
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
          .limit(MAX_LINKED)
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

    const amount = amountOf(unpaidTxSnap.docs, available);

    const teacherName = teacherSnap.exists ? String(teacherSnap.data()?.displayName || '') : '';
    const txIds = unpaidTxSnap.docs.map((d) => d.id);

    tx.set(payoutRef, {
      payoutId: payoutRef.id,
      teacherId: String(uid),
      teacherName,
      amount,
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
      amount,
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
      if (pData.status !== 'requested') {
        throw makeErr('failed-precondition', 'هذا الطلب ليس من رصيد الدفع الإلكتروني أو تم رفضه، ولا يُسوّى من المحفظة');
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
    const col = db.collection('transactions');
    let settleAmount;
    let toSettle;
    if (pRef) {
      toSettle = (await tx.get(col.where('payoutId', '==', pRef.id))).docs;
      settleAmount = round2(pData.amount);
    } else {
      const [openSnap, unpaidSnap] = await Promise.all([
        tx.get(db.collection('payout_requests').where('teacherId', '==', targetTeacherId).where('status', '==', 'requested').limit(1)),
        tx.get(col.where('teacherId', '==', targetTeacherId).where('payoutStatus', '==', 'unpaid').where('status', '==', 'paid').limit(MAX_LINKED)),
      ]);
      if (!openSnap.empty) throw makeErr('failed-precondition', 'فيه طلب تسوية مفتوح للمدرس. أكّد الطلب نفسه من القائمة.');
      toSettle = unpaidSnap.docs;
      settleAmount = amountOf(toSettle, available);
    }

    if (settleAmount <= 0) {
      throw makeErr('failed-precondition', 'لا يوجد مبلغ متاح للتسوية');
    }
    if (settleAmount > available + 0.01) {
      throw makeErr('failed-precondition', `رصيد المحفظة الحالي (${available}) أقل من مبلغ التسوية (${settleAmount})`);
    }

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
  requestWalletPayout,
  settleTeacherPayout,
};
