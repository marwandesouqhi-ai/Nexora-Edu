import { useEffect, useState } from 'react';
import { DialogGuard } from '../components/DialogGuard';
import { httpsCallable } from 'firebase/functions';
import { getMessaging, getToken, isSupported } from 'firebase/messaging';
import { Bell, BellRing, CalendarClock, ExternalLink, Loader2, Lock, PlayCircle, Radio, X } from 'lucide-react';
import { app, functions } from '../lib/firebase';
import { VAPID_KEY } from '../lib/pushNotifications';
import type { ExamIdentity } from '../lib/examApi';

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
}

interface LessonAccessResult {
  lessonId: string;
  title: string;
  type: 'LIVE' | 'RECORDED';
  provider: string;
  url: string;
  youtubeVideoId: string | null;
  jitsiEmbedUrl: string | null;
  watermarkText: string;
  attendanceRecorded: boolean;
}

/** `identity`: code + phone from the portal login, or the signed-in account with one teacher record. */
export function StudentLessons({ identity }: { identity: ExamIdentity }) {
  const [lessons, setLessons] = useState<StudentLessonItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [active, setActive] = useState<LessonAccessResult | null>(null);
  const [pushState, setPushState] = useState<'idle' | 'loading' | 'enabled' | 'denied'>('idle');
  const [wmShift, setWmShift] = useState(0);

  // Periodically move watermark position so cropping/masking it is impractical
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setWmShift((s) => (s + 1) % 4), 7000);
    return () => window.clearInterval(t);
  }, [active]);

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
      setPushState('enabled');
    } catch {
      setPushState('idle');
      setError('تعذر تفعيل الإشعارات حالياً، حاول مرة أخرى.');
    }
  }

  async function load() {
    setLoading(true);
    setError('');
    try {
      const fn = httpsCallable<ExamIdentity, { lessons: StudentLessonItem[] }>(
        functions,
        'listStudentLessons'
      );
      const res = await fn(identity);
      setLessons(res.data.lessons || []);
    } catch {
      setError('تعذر تحميل الحصص حالياً، حاول مرة أخرى.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity.code, identity.phone, identity.studentId]);

  async function openLesson(lesson: StudentLessonItem) {
    setBusyId(lesson.id);
    setError('');
    try {
      const fn = httpsCallable<
        ExamIdentity & { lessonId: string },
        LessonAccessResult
      >(functions, 'getLessonAccess');
      const res = await fn({ ...identity, lessonId: lesson.id });
      const data = res.data;
      if (data.youtubeVideoId || data.jitsiEmbedUrl) {
        setActive(data);
      } else {
        window.open(data.url, '_blank', 'noopener,noreferrer');
      }
      setLessons((prev) => prev.map((x) => (x.id === lesson.id ? { ...x, alreadyJoined: true } : x)));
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
            يتم تسجيل حضورك تلقائياً عند دخول الحصة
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
                    <span className="rounded-full bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-bold">
                      تم تسجيل حضورك ✓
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
                    <span>مقفلة — تتطلب سداد اشتراك الشهر الحالي. تواصل مع المدرس للتفعيل.</span>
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
                    ? 'انضم للحصة الآن'
                    : 'مشاهدة الحصة'}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {active ? (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          onClick={() => setActive(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl rounded-2xl bg-[#0B1120] border border-[#1F2937] overflow-hidden shadow-2xl"
          >
            <DialogGuard onClose={() => setActive(null)} label="مشغل الحصة" />
            <div className="px-4 py-3 flex items-center justify-between border-b border-[#1F2937] text-white">
              <div className="font-bold text-sm truncate">{active.title}</div>
              <button
                type="button"
                onClick={() => setActive(null)}
                className="p-1.5 rounded-lg hover:bg-white/10"
                aria-label="إغلاق المشغل"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div
              onContextMenu={(e) => e.preventDefault()}
              className="relative w-full aspect-video bg-black overflow-hidden select-none"
            >
              {active.youtubeVideoId ? (
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${active.youtubeVideoId}?rel=0&modestbranding=1&iv_load_policy=3`}
                  title={active.title}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              ) : active.jitsiEmbedUrl ? (
                <iframe
                  src={active.jitsiEmbedUrl}
                  title={active.title}
                  className="w-full h-full border-0"
                  allow="camera; microphone; fullscreen; display-capture; autoplay"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              ) : null}

              {/* Dynamic repeating diagonal watermark overlay on BOTH YouTube & Jitsi live streams */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 select-none overflow-hidden z-10"
              >
                <div className="absolute -inset-12 grid grid-cols-3 gap-12 place-items-center -rotate-12 opacity-25">
                  {Array.from({ length: 9 }).map((_, idx) => (
                    <span
                      key={idx}
                      className="text-white font-black text-[11px] sm:text-xs tracking-wider whitespace-nowrap drop-shadow"
                    >
                      {active.watermarkText}
                    </span>
                  ))}
                </div>
                <span
                  className={`absolute text-white/40 font-black text-xs sm:text-sm tracking-wider px-2 py-0.5 rounded bg-black/20 transition-all duration-1000 ${
                    wmShift === 0
                      ? 'top-[14%] right-[10%]'
                      : wmShift === 1
                      ? 'bottom-[18%] left-[10%]'
                      : wmShift === 2
                      ? 'top-[48%] left-[32%]'
                      : 'bottom-[16%] right-[14%]'
                  }`}
                >
                  {active.watermarkText}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
