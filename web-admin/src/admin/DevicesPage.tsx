import { EmailVolume } from './EmailVolume';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { History, Mail, MonitorSmartphone, Search } from 'lucide-react';
import type { DocumentSnapshot, Timestamp } from 'firebase/firestore';
import { endAccount, endDevice, fetchDevices, fetchLoginEvents, type DeviceFilter, type DeviceSession, type LoginEvent } from '../lib/devicesApi';
import { currentSessionId } from '../lib/deviceSession';
import { userMessage } from '../lib/userMessage';
import type { PageProps } from './pageTypes';
import { Badge, cardCls, ConfirmModal, Empty, ghostBtn, inputCls } from './ui';

type Tab = 'devices' | 'log' | 'emails';
const ROLE: Record<string, string> = { OWNER: 'مالك المنصة', ADMIN: 'فريق الإدارة', TEACHER: 'مدرس', ASSISTANT: 'مساعد', STUDENT: 'طالب / ولي أمر', STUDENT_CODE: 'طالب بالكود', PARENT_CODE: 'ولي أمر بالكود' };
const PORTAL: Record<string, string> = { student: 'موقع الطلاب', teacher: 'موقع المدرسين', admin: 'لوحة الإدارة' };
const EVENT: Record<string, { label: string; tone: 'ok' | 'warn' | 'bad' | 'muted' }> = {
  LOGIN: { label: 'تسجيل دخول', tone: 'ok' },
  CODE_LOGIN: { label: 'دخول بالكود', tone: 'ok' },
  LOGOUT: { label: 'تسجيل خروج', tone: 'muted' },
  LOGOUT_BY_ADMIN: { label: 'أوقفته الإدارة', tone: 'warn' },
  LOGOUT_ALL_BY_ADMIN: { label: 'أوقفت الإدارة كل الأجهزة', tone: 'warn' },
  EMAIL_VERIFICATION_SENT: { label: 'رسالة تفعيل البريد', tone: 'muted' },
  PASSWORD_RESET_REQUESTED: { label: 'طلب تغيير كلمة المرور', tone: 'warn' },
  LOGIN_FAILED: { label: 'محاولة دخول فاشلة', tone: 'bad' },
};
const DEVICE: Record<string, string> = { Mobile: 'موبايل', Tablet: 'تابلت', Desktop: 'كمبيوتر' };

const when = (t?: Timestamp) => t?.toDate().toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }) ?? '-';
const relative = new Intl.RelativeTimeFormat('ar-EG-u-nu-latn', { numeric: 'auto' });
function ago(t: Timestamp) {
  const minutes = Math.round((t.toMillis() - Date.now()) / 60_000);
  if (minutes > -60) return relative.format(Math.min(minutes, 0), 'minute');
  return minutes > -1440 ? relative.format(Math.round(minutes / 60), 'hour') : relative.format(Math.round(minutes / 1440), 'day');
}
const countryNames = new Intl.DisplayNames(['ar'], { type: 'region' });
const country = (c?: string | null) => (c ? `${countryNames.of(c) ?? c} (${c})` : 'غير معروفة');

const th = 'py-3 px-2 font-bold';
const td = 'py-3 px-2 whitespace-nowrap';

function Who({ r }: { r: DeviceSession | LoginEvent }) {
  return (
    <td className={td}>
      <b dir="auto">{r.name || r.email || 'غير معروف'}</b>
      {r.name && r.email ? <div dir="ltr" title={r.email} className="max-w-44 truncate text-[11px] text-[var(--text-muted)] text-right">{r.email}</div> : null}
      <div className="text-[11px] text-[var(--text-muted)]">{[r.role ? ROLE[r.role] : null, r.portal ? PORTAL[r.portal] : null].filter(Boolean).join(' • ')}</div>
    </td>
  );
}
function Where({ r }: { r: DeviceSession | LoginEvent }) {
  return (
    <>
      <td className={td}><span dir="ltr" className="tabular-nums">{r.ip ?? '-'}</span></td>
      <td className={td}>{r.ip ? country(r.country) : '-'}</td>
      <td className={td}>{r.platform ?? '-'}</td>
      <td className={td}>{r.device ? DEVICE[r.device] ?? r.device : '-'}</td>
      <td className={td}>{r.browser ?? '-'}</td>
      <td className={td}><span dir="ltr">{r.timezone ?? '-'}</span></td>
    </>
  );
}
const WHERE_HEADS = ['IP', 'الدولة', 'النظام', 'الجهاز', 'المتصفح', 'التوقيت المحلي'];

export function DevicesPage({ notify }: PageProps) {
  const [tab, setTab] = useState<Tab>('devices');
  const [filter, setFilter] = useState<DeviceFilter>({ portal: '', search: '' });
  const [typed, setTyped] = useState('');
  const [devices, setDevices] = useState<DeviceSession[]>([]);
  const [events, setEvents] = useState<LoginEvent[]>([]);
  const [next, setNext] = useState<DocumentSnapshot | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [ending, setEnding] = useState<{ s: DeviceSession; all: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);

  const load = useCallback(async (after: DocumentSnapshot | null) => {
    const mine = ++turn.current; // an answer to an older question is dropped
    setState('loading');
    try {
      if (tab === 'devices') {
        const p = await fetchDevices(filter, after);
        if (mine !== turn.current) return;
        setDevices((old) => (after ? [...old, ...p.rows] : p.rows));
        setNext(p.next);
      } else {
        const p = await fetchLoginEvents(filter, after);
        if (mine !== turn.current) return;
        setEvents((old) => (after ? [...old, ...p.rows] : p.rows));
        setNext(p.next);
      }
      setState('ready');
    } catch {
      if (mine === turn.current) setState('error');
    }
  }, [tab, filter]);
  useEffect(() => {
    setDevices([]);
    setEvents([]);
    setNext(null);
    if (tab !== 'emails') void load(null);
  }, [load, tab]);

  const end = async () => {
    if (!ending) return;
    const { s, all } = ending;
    setBusy(true);
    try {
      await (all ? endAccount(s.uid) : endDevice(s.id));
      setDevices((old) => old.filter((d) => (all ? d.uid !== s.uid : d.id !== s.id)));
      notify(all ? 'تم تسجيل الخروج من كل أجهزة الحساب' : 'تم تسجيل خروج الجهاز');
      setEnding(null);
    } catch (e) {
      notify(userMessage(e, 'تعذر تسجيل الخروج. حاول مرة أخرى.'), 'err');
    } finally {
      setBusy(false);
    }
  };

  const heads = tab === 'devices' ? ['م', 'آخر نشاط (بيتحدث كل ساعة)', 'أول نشاط', 'الحساب', ...WHERE_HEADS, 'إجراء'] : ['م', 'الوقت', 'الحدث', 'الحساب', ...WHERE_HEADS];
  const count = tab === 'devices' ? devices.length : events.length;
  const here = currentSessionId();
  const tabBtn = (id: Tab, label: string, hint: string, icon: ReactNode) => (
    <button type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
      className={`min-h-14 rounded-2xl border px-4 py-2.5 text-right cursor-pointer ${tab === id ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]' : 'border-transparent hover:bg-[var(--glass-bg-soft)]'}`}>
      <span className="flex items-center gap-2 text-sm font-bold">{icon}{label}</span>
      <span className="text-[11px] text-[var(--text-muted)]">{hint}</span>
    </button>
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-black">الأجهزة وسجل الدخول</h1>
        <p className="text-xs text-[var(--text-muted)]">كل الأجهزة المسجلة دخول على موقع الطلاب وموقع المدرسين ولوحة الإدارة. السجل بيتحفظ 90 يوم.</p>
      </div>
      <div role="tablist" aria-label="أقسام الأجهزة" className="flex flex-wrap gap-2">
        {tabBtn('devices', 'الأجهزة المسجلة دخول', 'الجلسات الحالية', <MonitorSmartphone className="w-4 h-4" />)}
        {tabBtn('log', 'سجل الدخول', 'دخول وخروج ومحاولات', <History className="w-4 h-4" />)}
        {tabBtn('emails', 'رسايل الحسابات', 'التفعيل ونسيت الباسورد', <Mail className="w-4 h-4" />)}
      </div>

      {tab === 'emails' ? <EmailVolume /> : (
      <section className={`${cardCls} p-5 space-y-4`} aria-label={tab === 'devices' ? 'الأجهزة المسجلة دخول' : 'سجل الدخول'}>
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setFilter({ ...filter, search: typed.trim() }); }}>
          <input aria-label="بحث بالـ IP أو البريد" placeholder="البريد كامل أو الـ IP..." dir={typed ? 'ltr' : 'rtl'} value={typed} maxLength={120} onChange={(e) => { setTyped(e.target.value); if (!e.target.value && filter.search) setFilter({ ...filter, search: '' }); }} className={`${inputCls} max-w-64`} />
          <button type="submit" className={ghostBtn}><Search className="w-4 h-4 inline" /> بحث</button>
          <select aria-label="الموقع" value={filter.portal} disabled={Boolean(filter.search)} onChange={(e) => setFilter({ ...filter, portal: e.target.value as DeviceFilter['portal'] })} className={`${inputCls} max-w-48`}>
            <option value="">كل المواقع</option>
            {Object.entries(PORTAL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button type="button" className={ghostBtn} onClick={() => void load(null)}>تحديث</button>
        </form>

        {state === 'error' ? <p role="alert" className="text-xs font-bold text-rose-600 dark:text-rose-300">تعذر تحميل البيانات. حاول مرة أخرى.</p> : null}
        {count === 0 && state === 'ready' ? <Empty>{filter.search ? 'مفيش نتائج. اكتب الـ IP أو البريد كامل.' : 'مفيش بيانات لسه. الأجهزة بتظهر هنا مع أول فتح للموقع.'}</Empty> : null}
        {count > 0 ? (
          <div className="overflow-x-auto rounded-2xl border border-[var(--glass-border)]" tabIndex={0} role="region" aria-label="جدول البيانات">
            <table className="w-full text-xs text-right">
              <thead><tr className="bg-[var(--glass-bg-soft)] text-[var(--text-muted)]">{heads.map((h) => <th key={h} scope="col" className={th}>{h}</th>)}</tr></thead>
              <tbody>
                {tab === 'devices'
                  ? devices.map((s, i) => (
                      <tr key={s.id} className="border-t border-[var(--glass-border)]">
                        <td className={`${td} font-bold tabular-nums`}>{i + 1}</td>
                        <td className={td}>{ago(s.lastAt)}{s.id === here ? <div className="mt-1"><Badge tone="ok">الجهاز ده</Badge></div> : null}</td>
                        <td className={td}>{when(s.firstAt)}</td>
                        <Who r={s} />
                        <Where r={s} />
                        <td className={td}>
                          <div className="flex flex-col gap-1.5">
                            <button type="button" onClick={() => setEnding({ s, all: false })} className="min-h-10 rounded-xl border border-rose-300 px-3 font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer">تسجيل خروج</button>
                            <button type="button" onClick={() => setEnding({ s, all: true })} className={ghostBtn}>كل أجهزته</button>
                          </div>
                        </td>
                      </tr>
                    ))
                  : events.map((e, i) => (
                      <tr key={e.id} className="border-t border-[var(--glass-border)]">
                        <td className={`${td} font-bold tabular-nums`}>{i + 1}</td>
                        <td className={td}>{when(e.at)}</td>
                        <td className={td}><Badge tone={EVENT[e.type]?.tone ?? 'muted'}>{EVENT[e.type]?.label ?? e.type}</Badge>{e.actorName ? <div className="text-[11px] text-[var(--text-muted)]">بواسطة {e.actorName}</div> : null}</td>
                        <Who r={e} />
                        <Where r={e} />
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {state === 'loading' ? <div className="h-16 animate-pulse rounded-2xl bg-[var(--glass-bg-soft)]" aria-busy="true" /> : null}
        {next && state === 'ready' ? <button type="button" className={ghostBtn} onClick={() => void load(next)}>عرض المزيد</button> : null}
      </section>
      )}

      {ending ? (
        <ConfirmModal
          title={ending.all ? 'تسجيل خروج من كل الأجهزة' : 'تسجيل خروج الجهاز'}
          message={ending.all
            ? `${ending.s.name || ending.s.email} هيخرج من كل أجهزته وهيحتاج يدخل بكلمة المرور من جديد. استخدمها لو الحساب اتسرق.`
            : `${ending.s.name || ending.s.email} هيخرج من ${DEVICE[ending.s.device ?? ''] ?? 'الجهاز'} (${ending.s.browser}). لو شاكك إن الحساب اتسرق، استخدم «كل أجهزته».`}
          confirmLabel="تسجيل خروج"
          tone="danger"
          busy={busy}
          onConfirm={() => end()}
          onClose={() => setEnding(null)}
        />
      ) : null}
    </div>
  );
}
