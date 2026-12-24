import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { CheckCircle2, Loader2, Star } from 'lucide-react';
import { db, functions } from '../lib/firebase';
import { formatDateAr } from '../lib/hostedPaymentsApi';

interface ReviewDoc {
  id: string;
  studentId: string;
  studentName: string;
  rating: number;
  comment: string;
  updatedAt?: unknown;
  createdAt?: unknown;
}

const PAGE_SIZE = 10;

export function TeacherReviewsSection({
  teacherId,
  averageRating = 0,
  ratingsCount = 0,
  studentUid,
}: {
  teacherId: string;
  averageRating?: number;
  ratingsCount?: number;
  studentUid?: string | null;
}) {
  const [reviews, setReviews] = useState<ReviewDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot | null>(null);

  // Student review eligibility & form
  const [canReview, setCanReview] = useState(false);
  const [hasExistingReview, setHasExistingReview] = useState(false);
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Live local summary reflecting newly submitted review instantly without refetching teacher doc
  const [localAvg, setLocalAvg] = useState(averageRating);
  const [localCount, setLocalCount] = useState(ratingsCount);

  useEffect(() => {
    setLocalAvg(averageRating);
    setLocalCount(ratingsCount);
  }, [averageRating, ratingsCount]);

  const [loadFailed, setLoadFailed] = useState(false);

  async function loadReviews(reset = true) {
    setLoadFailed(false);
    if (reset) setLoading(true);
    else setLoadingMore(true);
    try {
      const col = collection(db, 'teachers', teacherId, 'reviews');
      const q = reset
        ? query(col, orderBy('updatedAt', 'desc'), limit(PAGE_SIZE))
        : query(col, orderBy('updatedAt', 'desc'), startAfter(lastDoc), limit(PAGE_SIZE));
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReviewDoc, 'id'>) }));
      setReviews((prev) => (reset ? list : [...prev, ...list]));
      setLastDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
      setHasMore(snap.docs.length === PAGE_SIZE);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }

  useEffect(() => {
    void loadReviews(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teacherId]);

  useEffect(() => {
    if (!studentUid) {
      setCanReview(false);
      setHasExistingReview(false);
      return;
    }
    let alive = true;
    (async () => {
      try {
        const [enrSnap, myRevSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'enrollments'),
              where('studentId', '==', studentUid),
              where('teacherId', '==', teacherId),
              limit(5)
            )
          ),
          getDoc(doc(db, 'teachers', teacherId, 'reviews', studentUid)).catch(() => null),
        ]);
        if (!alive) return;
        const eligible = enrSnap.docs.some((d) => {
          const st = d.data()?.status;
          return st === 'paid' || st === 'expired';
        });
        setCanReview(eligible);
        if (myRevSnap?.exists()) {
          const d = myRevSnap.data() as Partial<ReviewDoc>;
          setHasExistingReview(true);
          if (typeof d.rating === 'number') setRating(d.rating);
          if (typeof d.comment === 'string') setComment(d.comment);
        } else {
          setHasExistingReview(false);
        }
      } catch {
        if (alive) setCanReview(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [studentUid, teacherId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const fn = httpsCallable<
        { teacherId: string; rating: number; comment: string },
        { ok: boolean; updated: boolean; studentName: string; rating: number; comment: string }
      >(functions, 'submitTeacherReview');
      const res = await fn({ teacherId, rating, comment: comment.trim() });
      setMsg({
        ok: true,
        text: res.data.updated ? 'تم تحديث تقييمك بنجاح ✓' : 'شكراً لك! تم إضافة تقييمك بنجاح ✓',
      });
      if (!res.data.updated) {
        setLocalCount((c) => c + 1);
      }
      setHasExistingReview(true);
      await loadReviews(true);
    } catch (err) {
      setMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'تعذر حفظ التقييم حالياً',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 pt-4" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <h2 className="font-black text-lg text-slate-900 dark:text-white">آراء الطلاب</h2>
          {localCount > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 px-3 py-1 text-xs font-black">
              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
              <span>{localAvg.toFixed(1)}</span>
              <span className="font-bold opacity-80">({localCount} تقييم)</span>
            </span>
          ) : (
            <span className="rounded-full bg-slate-100 dark:bg-[#1B253A] text-slate-500 dark:text-slate-400 px-3 py-1 text-xs font-bold">
              جديد — لا توجد تقييمات بعد
            </span>
          )}
        </div>
      </div>

      {/* Interactive Review Form — ONLY for verified subscribed students */}
      {canReview ? (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl bg-white dark:bg-[#0F172A] border border-[#1D4ED8]/30 p-5 space-y-3"
        >
          <div className="font-bold text-sm text-slate-900 dark:text-white">
            {hasExistingReview ? 'تعديل تقييمك للمدرس' : 'قيّم تجربتك مع المدرس'}
          </div>
          <div className="flex items-center gap-1.5" role="radiogroup" aria-label="اختر عدد النجوم">
            {[1, 2, 3, 4, 5].map((starVal) => {
              const active = (hoverRating || rating) >= starVal;
              return (
                <button
                  key={starVal}
                  type="button"
                  onClick={() => setRating(starVal)}
                  onMouseEnter={() => setHoverRating(starVal)}
                  onMouseLeave={() => setHoverRating(0)}
                  aria-label={`${starVal} نجوم`}
                  className="p-1 transition hover:scale-110"
                >
                  <Star
                    className={`w-7 h-7 ${
                      active
                        ? 'fill-amber-400 text-amber-500'
                        : 'text-slate-300 dark:text-slate-600'
                    }`}
                  />
                </button>
              );
            })}
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 mr-2">{rating} من 5</span>
          </div>
          <div>
            <textarea
              rows={3}
              maxLength={400}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="اكتب رأيك باختصار لمساعدة زملائك (اختياري — بحد أقصى 400 حرف)..."
              className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-white outline-none focus:border-[#1D4ED8]"
            />
            <div className="text-[10px] text-slate-500 dark:text-slate-400 text-left mt-0.5">{comment.length} / 400</div>
          </div>

          {msg ? (
            <div
              className={`rounded-xl px-3 py-2 text-xs font-bold ${
                msg.ok
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-500/10 text-red-700 dark:text-red-300'
              }`}
            >
              {msg.text}
            </div>
          ) : null}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-5 py-2 text-xs font-bold transition disabled:opacity-60"
            >
              {saving ? 'جارٍ الحفظ...' : hasExistingReview ? 'تعديل تقييمك' : 'إرسال التقييم'}
            </button>
          </div>
        </form>
      ) : null}

      {/* Paginated Reviews List */}
      {loading ? (
        <div className="py-8 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-[#1D4ED8] dark:text-[#60A5FA]" />
        </div>
      ) : loadFailed && reviews.length === 0 ? (
        <div role="alert" className="rounded-2xl border border-dashed border-red-300 dark:border-red-500/40 p-6 text-center text-xs text-red-700 dark:text-red-300 space-y-2">
          <p className="font-bold">تعذر تحميل التقييمات.</p>
          <button type="button" onClick={() => void loadReviews(true)} className="min-h-11 px-4 rounded-xl border border-current font-bold cursor-pointer">
            إعادة المحاولة
          </button>
        </div>
      ) : reviews.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-[#1F2937] p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          لا توجد تقييمات لهذا المدرس حتى الآن.
        </div>
      ) : (
        <div className="space-y-3">
          {reviews.map((rev) => (
            <article
              key={rev.id}
              className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-4 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-black text-sm text-slate-900 dark:text-white">{rev.studentName}</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-bold">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>طالب مشترك ✓</span>
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star
                      key={n}
                      className={`w-3.5 h-3.5 ${
                        n <= rev.rating
                          ? 'fill-amber-400 text-amber-500'
                          : 'text-slate-200 dark:text-slate-700'
                      }`}
                    />
                  ))}
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-2">{formatDateAr(rev.updatedAt || rev.createdAt)}</span>
                </div>
              </div>
              {rev.comment ? (
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{rev.comment}</p>
              ) : null}
            </article>
          ))}
        </div>
      )}

      {hasMore && !loading ? (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void loadReviews(false)}
            className="inline-flex items-center gap-2 rounded-xl border border-[#1D4ED8]/40 text-[#1D4ED8] dark:text-[#60A5FA] hover:bg-[#1D4ED8]/10 px-5 py-2 text-xs font-bold"
          >
            {loadingMore ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            <span>عرض المزيد</span>
          </button>
        </div>
      ) : null}
    </section>
  );
}
