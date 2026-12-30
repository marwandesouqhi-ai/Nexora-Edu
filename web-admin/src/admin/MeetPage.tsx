import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Link2, Loader2, RefreshCw, ShieldCheck, Unplug, Video } from 'lucide-react';
import { disconnectMeet, getMeetStatus, startMeetConnect, testMeetConnection, type MeetStatus } from '../lib/meetApi';
import { userMessage } from '../lib/userMessage';
import type { PageProps } from './pageTypes';
import { Badge, cardCls, ConfirmModal, ghostBtn, primaryBtn } from './ui';

const when = (ms: number | null) =>
  ms ? new Date(ms).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

const STEP = 'flex items-start gap-3';

/**
 * One Google account for the whole platform: it makes the Meet rooms, so a teacher never signs in to
 * Google and their own name never shows in the class. The token lives in Secret Manager; this page only
 * ever sees metadata.
 */
export function MeetPage({ notify }: PageProps) {
  const [status, setStatus] = useState<MeetStatus | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busy, setBusy] = useState<'connect' | 'test' | 'off' | null>(null);
  const [tested, setTested] = useState<{ uri: string; source: string } | null>(null);
  const [askingOff, setAskingOff] = useState(false);

  const load = useCallback(async () => {
    setState('loading');
    try {
      setStatus(await getMeetStatus());
      setState('ready');
    } catch {
      setState('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const connect = async () => {
    setBusy('connect');
    setTested(null);
    try {
      const { url } = await startMeetConnect();
      window.open(url, '_blank', 'noopener,noreferrer');
      notify('اتفتح تاب جوجل. اختار حساب المنصة ووافق على الصلاحيتين، وبعدها ارجع هنا واضغط «اختبر الاتصال».');
    } catch (e) {
      notify(userMessage(e, 'تعذر بدء ربط حساب جوجل'), 'err');
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy('test');
    setTested(null);
    try {
      const r = await testMeetConnection();
      setTested({ uri: r.meetingUri, source: r.source });
      notify('تم إنشاء اجتماع تجريبي فعلاً. الحساب شغال.');
      await load();
    } catch (e) {
      notify(userMessage(e, 'الحساب مربوط بس إنشاء الاجتماع فشل'), 'err');
      await load();
    } finally {
      setBusy(null);
    }
  };

  const turnOff = async () => {
    setBusy('off');
    try {
      await disconnectMeet();
      notify('اتمسح التوكن من السيرفر. المنصة مش هتعمل اجتماعات لحد ما تربط تاني.');
      setTested(null);
      await load();
    } catch (e) {
      notify(userMessage(e, 'تعذر فصل الحساب'), 'err');
    } finally {
      setBusy(null);
      setAskingOff(false);
    }
  };

  const ready = status?.available === true;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black flex items-center gap-2">
            <Video className="w-5 h-5" />
            جوجل ميت للحصص الأونلاين
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            حساب جوجل واحد للمنصة هو اللي بيعمل الاجتماعات، فالمدرس مش بيدخل جوجل واسمه مش بيظهر للطلاب.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {state === 'loading' ? (
            <Badge tone="muted">جارٍ التحقق...</Badge>
          ) : state === 'error' ? (
            <Badge tone="bad">تعذر قراءة الحالة</Badge>
          ) : ready ? (
            <Badge tone="ok">شغال</Badge>
          ) : status?.connected ? (
            <Badge tone="warn">مربوط بس مش جاهز</Badge>
          ) : (
            <Badge tone="muted">مش مربوط</Badge>
          )}
          <button type="button" onClick={() => void load()} className={ghostBtn} disabled={state === 'loading'}>
            <RefreshCw className={`w-3.5 h-3.5 ${state === 'loading' ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className={`${cardCls} p-5 space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-bold">
            {status?.accountEmail ? `الحساب: ${status.accountEmail}` : 'مفيش حساب مربوط'}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            آخر اختبار: {when(status?.lastCheckedMs ?? null)} • آخر ربط: {when(status?.connectedAtMs ?? null)}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-[var(--text-muted)]">طريقة إنشاء اللينك:</span>
          <Badge tone={status?.linkSource === 'CALENDAR' ? 'warn' : status?.linkSource === 'MEET_API' ? 'ok' : 'muted'}>
            {status?.linkSource === 'CALENDAR'
              ? 'من تقويم جوجل (خطة بديلة)'
              : status?.linkSource === 'MEET_API'
                ? 'Meet API مباشرة'
                : 'لسه متجربتش'}
          </Badge>
        </div>
        {status?.lastError ? (
          <p role="alert" className="rounded-2xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-[11px] font-bold text-rose-600 dark:text-rose-300">
            آخر خطأ: {status.lastError}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" onClick={() => void connect()} className={primaryBtn} disabled={busy !== null}>
            {busy === 'connect' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
            {status?.connected ? 'اربط حساب تاني' : 'اربط حساب جوجل'}
          </button>
          <button
            type="button"
            onClick={() => void test()}
            className={ghostBtn}
            disabled={busy !== null || !status?.connected}
          >
            {busy === 'test' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            اختبر الاتصال
          </button>
          <button
            type="button"
            onClick={() => setAskingOff(true)}
            className={ghostBtn}
            disabled={busy !== null || !status?.connected}
          >
            {busy === 'off' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Unplug className="w-3.5 h-3.5" />}
            افصل الحساب
          </button>
        </div>
        {tested ? (
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              اتعمل اجتماع تجريبي فعلاً
            </span>
            <a href={tested.uri} target="_blank" rel="noopener noreferrer" dir="ltr" className="mt-1 flex items-center gap-1 font-mono underline">
              {tested.uri}
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        ) : null}
      </div>

      <div className={`${cardCls} p-5 space-y-4 text-xs`}>
        <h3 className="font-black text-sm">إيه اللي بيحصل بعد الربط</h3>
        <div className={STEP}>
          <CheckCircle2 className="w-4 h-4 mt-0.5 text-[var(--mint)]" />
          <p>
            لما المدرس يضيف حصة ويختار «جوجل ميت تلقائي»، السيرفر بيعمل الاجتماع ويكتب اللينك على الحصة في نفس اللحظة. لو جوجل رفض،
            الحصة مش بتتحفظ، والمدرس بيشوف السبب ويقدر يستخدم Jitsi.
          </p>
        </div>
        <div className={STEP}>
          <CheckCircle2 className="w-4 h-4 mt-0.5 text-[var(--mint)]" />
          <p>
            اللينك مش بيتخزن في مكان الطالب يقراه. صفحة الطالب بتطلبه من السيرفر، والسيرفر بيرجّعه لطالب متأكد من هويته، في نفس مجموعة
            الحصة، وله شهر مدفوع مع المدرس ده.
          </p>
        </div>
        <div className={STEP}>
          <CheckCircle2 className="w-4 h-4 mt-0.5 text-[var(--mint)]" />
          <p>
            جوجل ميت نفسه مش بيمنع حد عنده اللينك من إنه يدخل. اللي بيمنع التسريب هو بوابة المنصة، وده نفس الوضع مع Jitsi النهارده.
          </p>
        </div>
      </div>

      <div className={`${cardCls} p-5 space-y-3 text-xs`}>
        <h3 className="font-black text-sm">اللي لازم يكون متعمل على السيرفر (مرة واحدة)</h3>
        <ol className="list-decimal ps-5 space-y-1.5 leading-relaxed text-[var(--text-muted)]">
          <li>تشغيل Google Meet API وGoogle Calendar API على مشروع جوجل كلاود بتاع المنصة.</li>
          <li>تسجيل OAuth Client من نوع Web، وعنوان الرجوع: <code dir="ltr">/meetOAuthCallback</code> على نفس الدالة.</li>
          <li>
            تخزين <code dir="ltr">GOOGLE_MEET_CLIENT_ID</code> و<code dir="ltr">GOOGLE_MEET_CLIENT_SECRET</code> في Secret Manager، وربط
            صلاحية الوصول لحساب الدوال.
          </li>
        </ol>
        <p className="text-[11px] text-[var(--text-muted)]">الخطوات بالتفصيل في <code dir="ltr">docs/google-meet-setup.md</code> في الريبو.</p>
      </div>

      {askingOff ? (
        <ConfirmModal
          title="فصل حساب جوجل ميت"
          message="هيتمسح التوكن من السيرفر، والمنصة مش هتقدر تعمل اجتماعات جديدة لحد ما تربط تاني. الحصص القديمة ولينكاتها مش بتتأثر."
          confirmLabel="افصل"
          tone="danger"
          busy={busy === 'off'}
          onConfirm={() => void turnOff()}
          onClose={() => setAskingOff(false)}
        />
      ) : null}
    </div>
  );
}
