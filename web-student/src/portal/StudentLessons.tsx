import { useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { getMessaging, getToken, isSupported } from 'firebase/messaging';
import { Bell, BellRing, CalendarClock, ExternalLink, Loader2, Lock, PlayCircle, Radio } from 'lucide-react';
import { app, functions } from '../lib/firebase';
import { VAPID_KEY } from '../lib/pushNotifications';
import { lessonPushOn } from '../lib/accountPush';
import type { ExamIdentity } from '../lib/examApi';
import { LessonRoom, type LessonAccess, type Presence } from './LessonRoom';

interface StudentLessonItem {
  id: string;
  title: string;
  groupId: string;
  type: 'LIVE' | 'RECORDED';
  provider: 'YOUTUBE' | 'JITSI' | 'ZOOM' | 'GOOGLE_MEET' | 'EXTERNAL';
  startsAtMs: number | null;
  durationMinutes: number;
  notes?: string;
  requiresActiveSubscription: boolean;
  status: 'UPCOMING' | 'LIVE_NOW' | 'AVAILABLE' | 'ENDED' | 'LOCKED';
  alreadyJoined?: boolean;
  presence?: Presence | null;
}

const JOINED: Record<Presence, [string, string]> = {
  PRESENT: ['تم تسجيل حضورك ✓', 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'],
  PARTIAL: ['دخلت - حضور جزئي', 'bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'],
  ABSENT: ['المدرس سجّلك غائب', 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300'],
};

/** A live lesson opens this long before its start (LIVE_EARLY_MS in functions/lessons.js). */
const OPENS_EARLY_MS = 15 * 60_000;
const DAY_MS = 86_400_000;

/** `identity`: code + phone from the portal login, or the signed-in account with one teacher record. */
export function StudentLessons({ identity }: { identity: ExamIdentity }) {
  const [lessons, setLessons] = useState<StudentLessonItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [active, setActive] = useState<LessonAccess | null>(null);
  const [pushState, setPushState] = useState<'idle' | 'loading' | 'enabled' | 'denied'>('idle');

  async function enableLivePush() {
    if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
      setError('المتصفح الحالي لا يدعم إشعارات الخلفية.');
      return;
    }
    setPushState('loading');
    setError('');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setPushState('denied');
        setError('يرجى السماح بالإشعارات من إعدادات المتصفح ليصلك تنبيه البث المباشر.');
        return;
      }
      const supported = await isSupported().catch(() => false);
      if (!supported || !VAPID_KEY) {
        setPushState('idle');
        setError('إشعارات الخلفية غير مدعومة على هذا الجهاز.');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const messaging = getMessaging(app);
      const token = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
      if (!token) {
        setPushState('idle');
        setError('تعذر إنشاء رمز الإشعار.');
        return;
      }
      let deviceId = '';
      try {
        deviceId = localStorage.getItem('nexora_stu_push_did') || '';
        if (!deviceId) {
          deviceId = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(16).padStart(2, '0')).join('');
          localStorage.setItem('nexora_stu_push_did', deviceId);
        }
      } catch {
        deviceId = `d${Date.now()}`;
      }
      const fn = httpsCallable<
        ExamIdentity & { token: string; deviceId: string },
        { ok: boolean }
      >(functions, 'registerStudentPushToken');
      await fn({ ...identity, token, deviceId });
      lessonPushOn();
      setPushState('enabled');
    } catch {
      setPushState('idle');
      setError('تعذر تفعيل الإشعارات حالياً، حاول مرة أخرى.');
    }
  }

  /** `quiet`: the list stays on screen, and so does an open lesson. */
  async function load(quiet = false) {
    if (!quiet) {
      setLoading(true);
      setError('');
    }
    try {
      const fn = httpsCallable<ExamIdentity, { lessons: StudentLessonItem[] }>(
        functions,
        'listStudentLessons'
      );
      const res = await fn(identity);
      setLessons(res.data.lessons || []);
    } catch {
      if (!quiet) setError('تعذر تحميل الحصص حالياً، حاول مرة أخرى.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity.code, identity.phone, identity.studentId]);

  // the button opens by itself when the next lesson's time comes: one more look at the list, no polling
  useEffect(() => {
    const opens = Math.min(...lessons.flatMap((l) => (l.status === 'UPCOMING' && l.startsAtMs ? [l.startsAtMs - OPENS_EARLY_MS] : [])));
    const check = () => {
      if (document.visibilityState === 'visible' && opens <= Date.now()) void load(true);
    };
    const wait = opens - Date.now();
    // already past and the server still says no: the clock of this phone is ahead
    const t = wait < DAY_MS ? setTimeout(check, wait > 0 ? wait + 1000 : 60_000) : undefined;
    const alertOpened = (e: MessageEvent) => {
      if (e.data?.type === 'nexora-alert-opened') void load(true);
    };
    document.addEventListener('visibilitychange', check);
    navigator.serviceWorker?.addEventListener('message', alertOpened);
    return () => {
      clearTimeout(t);
      document.removeEventListener('visibilitychange', check);
      navigator.serviceWorker?.removeEventListener('message', alertOpened);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessons]);

  async function openLesson(lesson: StudentLessonItem) {
    setBusyId(lesson.id);
    setError('');
    try {
      const fn = httpsCallable<
        ExamIdentity & { lessonId: string },
        LessonAccess
      >(functions, 'getLessonAccess');
      const res = await fn({ ...identity, lessonId: lesson.id });
      setActive(res.data);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'تعذر فتح الحصة';
      setError(msg.replace(/^(SUBSCRIPTION_REQUIRED|LESSON_NOT_STARTED|LESSON_ENDED):\s*/, ''));
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <div className="rounded-2xl glass-card p-6 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
        <Loader2 className="w-4 h-4 animate-spin text-[#1D4ED8] dark:text-[#60A5FA]" />
        <span>جارٍ تحميل حصصك...</span>
      </div>
    );
  }

  if (lessons.length === 0 && !error) {
    return null; // Keep portal ultra-clean when teacher has no online lessons yet
  }

  return (
    <section className="rounded-2xl glass-card p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-black text-base text-slate-900 dark:text-white">حصصي الأونلاين</h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            في البث المباشر بتتحسب حاضر لو قعدت 70% من الحصة أو كتبت كود الحضور
          </p>
        </div>
        <button
          type="button"
          disabled={pushState === 'loading' || pushState === 'enabled'}
          onClick={() => void enableLivePush()}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold transition ${
            pushState === 'enabled'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
              : 'border border-[#1D4ED8]/40 text-[#1D4ED8] dark:text-[#60A5FA] hover:bg-[#1D4ED8]/10'
          }`}
        >
          {pushState === 'loading' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : pushState === 'enabled' ? (
            <BellRing className="w-3.5 h-3.5" />
          ) : (
            <Bell className="w-3.5 h-3.5" />
          )}
          <span>{pushState === 'enabled' ? 'الإشعارات مفعّلة ✓' : 'تفعيل تنبيهات البث المباشر'}</span>
        </button>
      </div>

      {error ? (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 px-3.5 py-2.5 text-xs font-bold text-amber-900 dark:text-amber-200">
          {error}
        </div>
      ) : null}

      <div className="space-y-2.5">
        {lessons.map((l) => {
          const isLocked = l.status === 'LOCKED';
          const isUpcoming = l.status === 'UPCOMING';
          const isEnded = l.status === 'ENDED';
          const disabled = isLocked || isUpcoming || isEnded || busyId === l.id;

          return (
            <div
              key={l.id}
              className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white/80 dark:bg-[#1B253A] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      l.status === 'LIVE_NOW'
                        ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'
                        : l.type === 'LIVE'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                        : 'bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300'
                    }`}
                  >
                    {l.type === 'LIVE' ? <Radio className="w-3 h-3" /> : <PlayCircle className="w-3 h-3" />}
                    {l.status === 'LIVE_NOW'
                      ? 'مباشر الآن'
                      : l.status === 'UPCOMING'
                      ? 'قريباً'
                      : l.status === 'ENDED'
                      ? 'انتهى'
                      : 'مسجلة'}
                  </span>
                  <span className="font-black text-sm text-slate-900 dark:text-white">{l.title}</span>
                  {l.alreadyJoined ? (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${JOINED[l.presence ?? 'PRESENT'][1]}`}>
                      {JOINED[l.presence ?? 'PRESENT'][0]}
                    </span>
                  ) : null}
                </div>
                {l.startsAtMs ? (
                  <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <CalendarClock className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#60A5FA]" />
                    <span>
                      {new Date(l.startsAtMs).toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' })} • {l.durationMinutes} دقيقة
                    </span>
                  </div>
                ) : null}
                {isLocked ? (
                  <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1">
                    <Lock className="w-3.5 h-3.5" />
                    <span>مقفلة — محتاجة اشتراك الشهر الحالي. ادفع من «الاشتراكات» في حسابك.</span>
                  </div>
                ) : l.notes ? (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{l.notes}</div>
                ) : null}
              </div>

              <button
                type="button"
                disabled={disabled}
                onClick={() => void openLesson(l)}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white px-4 py-2 text-xs font-bold transition"
              >
                {busyId === l.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isLocked ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : l.provider === 'YOUTUBE' || l.provider === 'JITSI' ? (
                  <PlayCircle className="w-3.5 h-3.5" />
                ) : (
                  <ExternalLink className="w-3.5 h-3.5" />
                )}
                <span>
                  {isLocked
                    ? 'مقفلة'
                    : isUpcoming
                    ? 'تفتح قبل 15 د'
                    : isEnded
                    ? 'انتهت'
                    : l.type === 'LIVE'
                    ? 'ادخل الحصة'
                    : 'مشاهدة الحصة'}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {active ? (
        <LessonRoom
          key={active.ticket}
          access={active}
          onClose={(presence) => {
            setLessons((prev) => prev.map((x) => (x.id === active.lessonId ? { ...x, alreadyJoined: true, presence } : x)));
            setActive(null);
          }}
        />
      ) : null}
    </section>
  );
}
