import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { signOutAccount } from '../lib/accountPush';
import { Compass, Loader2, LogOut, UserRound, XCircle } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { currencyLabel } from '../lib/utils';
import { cancelEnrollmentRequestApi, fetchMyEnrollmentRequests } from '../lib/marketplaceApi';
import { DELIVERY_MODE_LABEL, ENROLLMENT_STATUS_LABEL, type EnrollmentRequest } from '../types/marketplace';
import { StudentAuthModal } from './StudentAuthModal';
import { StudentPaymentsSection } from './StudentPaymentsSection';

export function StudentRequestsSection() {
  const [user, setUser] = useState<User | null>(null);
  const [requests, setRequests] = useState<EnrollmentRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [failed, setFailed] = useState(false);
  const [staffUser, setStaffUser] = useState<User | null>(null);

  async function load(uid: string) {
    setLoading(true);
    try {
      const list = await fetchMyEnrollmentRequests(uid);
      setRequests(list);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(null);
      setStaffUser(null);
      setRequests([]);
      if (!u) return;
      // A signed-in teacher / assistant is not a student: keep their session out of the student portal.
      void getDoc(doc(db, 'users', u.uid))
        .then((snap) => {
          if (cancelled) return;
          const mode = snap.exists() ? String(snap.data()?.accountMode || '') : '';
          if (mode === 'TEACHER' || mode === 'ASSISTANT' || mode === 'PLATFORM_OWNER' || mode === 'ADMIN_STAFF') {
            setStaffUser(u);
            return;
          }
          setUser(u);
          void load(u.uid);
        })
        .catch(() => {
          if (cancelled) return;
          setUser(u);
          void load(u.uid);
        });
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  async function handleCancel(id: string) {
    setBusyId(id);
    setMsg('');
    try {
      await cancelEnrollmentRequestApi(id);
      if (user) await load(user.uid);
    } catch {
      setMsg('تعذر إلغاء الطلب');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="rounded-2xl glass-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-black text-base text-slate-900 dark:text-white">دليل المدرسين وطلبات الاشتراك</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            تصفح المدرسين المعتمدين (أونلاين وأوفلاين) أو تابع حالة طلباتك
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            هنا بتتابع الطلبات اللي بعتها من حسابك على المنصة (بريد إلكتروني أو Google).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/explore"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold min-h-11 px-3.5 py-2 transition"
          >
            <Compass className="w-4 h-4" />
            <span>تصفح المدرسين</span>
          </a>
          {user ? (
            <button
              type="button"
              onClick={() => void signOutAccount()}
              className="min-h-11 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#1F2937] text-slate-500 dark:text-slate-400 hover:text-red-500 inline-flex items-center"
              title="تسجيل الخروج من حسابك"
            >
              <LogOut className="w-4 h-4" />
              <span className="text-xs font-bold ms-1.5">تسجيل الخروج</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-[#1F2937] text-xs font-bold min-h-11 px-3 py-2"
            >
              <UserRound className="w-4 h-4" />
              <span>سجّل دخولك لمتابعة طلباتي</span>
            </button>
          )}
        </div>
      </div>

      {msg ? <div className="text-xs text-red-600 dark:text-red-300">{msg}</div> : null}

      {staffUser ? (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
          أنت مسجّل الدخول كمدرس ({staffUser.email}). لمتابعة طلبات الاشتراك كطالب، سجّل الخروج أولاً ثم ادخل بحساب الطالب.
        </div>
      ) : null}

      {user ? (
        loading ? (
          <div className="py-6 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-[#1D4ED8] dark:text-[#60A5FA]" />
          </div>
        ) : failed ? (
          <div role="alert" className="rounded-xl bg-red-50 dark:bg-red-500/10 p-4 text-center text-xs text-red-700 dark:text-red-300 space-y-2">
            <p className="font-bold">تعذر تحميل طلبات الاشتراك.</p>
            <button type="button" onClick={() => void load(user.uid)} className="min-h-11 px-4 rounded-xl border border-current font-bold cursor-pointer">
              إعادة المحاولة
            </button>
          </div>
        ) : requests.length === 0 ? (
          <div className="rounded-xl bg-slate-50 dark:bg-[#1B253A] p-4 text-center text-xs text-slate-500 dark:text-slate-400">
            لا توجد طلبات اشتراك مرسلة بعد من حسابك ({user.email || user.displayName}).
          </div>
        ) : (
          <div className="space-y-2.5">
            {requests.map((r) => {
              const badge = ENROLLMENT_STATUS_LABEL[r.status];
              return (
                <div
                  key={r.id}
                  className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white/70 dark:bg-[#1B253A] p-3.5 flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm">{r.teacherName} — {r.offeringTitle}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {DELIVERY_MODE_LABEL[r.deliveryMode]} • {r.forExistingStudent ? 'ضمن اشتراكك الحالي من غير زيادة' : `الإجمالي: ${r.totalAmount} ${currencyLabel(r.currency)}`}
                      </div>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${badge.cls}`}>
                      {badge.text}
                    </span>
                  </div>
                  {r.createdJoinCode ? (
                    <div className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/10 rounded-lg px-2.5 py-1.5">
                      كود الطالب الخاص بك: <strong dir="ltr">{r.createdJoinCode}</strong> — تقدر تدخل بيه مع رقم موبايلك على البطاقة والامتحانات من «بوابة الطالب».
                    </div>
                  ) : null}
                  {r.teacherReply ? (
                    <div className="text-xs text-slate-600 dark:text-slate-300">رد المدرس: {r.teacherReply}</div>
                  ) : null}
                  {r.status === 'PENDING' || r.status === 'AWAITING_PAYMENT' ? (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => void handleCancel(r.id)}
                        className="inline-flex items-center min-h-11 gap-1 text-[11px] font-bold text-red-600 dark:text-red-300 hover:underline disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>إلغاء الطلب</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )
      ) : null}

      <StudentAuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={(u) => {
          setUser(u);
          void load(u.uid);
        }}
      />
      {user ? <StudentPaymentsSection studentId={user.uid} /> : null}
    </section>
  );
}
