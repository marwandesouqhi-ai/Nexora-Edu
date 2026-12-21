import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { collection, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  Bug,
  Box,
  CalendarClock,
  Clock,
  Database,
  FlaskConical,
  Gauge,
  GitBranch,
  GraduationCap,
  Hand,
  Inbox,
  LifeBuoy,
  List,
  Newspaper,
  Play,
  RotateCcw,
  ScrollText,
  Send,
  Shield,
  Wallet,
  Workflow,
} from 'lucide-react';
import { db, functions } from '../lib/firebase';
import { userMessage } from '../lib/userMessage';
import type { PageProps } from './pageTypes';
import { Badge, cardCls, ghostBtn, inputCls, primaryBtn } from './ui';

type AutoId = 'security' | 'backup' | 'monitoring' | 'digest' | 'planExpiry' | 'examAutoFinalize' | 'planAlerts' | 'supportAlerts' | 'marketplaceAlerts';
type Kind = 'trigger' | 'auto' | 'external' | 'sink';
type Icon = typeof Shield;

interface Settings {
  enabled: boolean;
  intervalHours: number;
  config: Record<string, number | boolean>;
  lastRunAt?: { toDate?: () => Date } | null;
  lastStatus?: 'ok' | 'alert' | 'error';
  lastMessage?: string;
  lastDelivery?: string | null;
  runCount?: number;
}

interface Field { key: string; label: string; min: number; max: number; kind?: 'bool' }
interface AutoDef { event?: boolean; label: string; sub: string; about: string; icon: Icon; defaults: Settings; fields: Field[]; note?: string }

const AUTOS: Record<AutoId, AutoDef> = {
  security: {
    label: 'فحص الأمان',
    sub: 'سجل الأمان كل يوم',
    about: 'يراجع سجل الأمان في آخر 24 ساعة، وينبّهك على تليجرام لو زادت محاولات الدخول الفاشلة أو ظهر حدث حرج أو محاولة رفع صلاحيات.',
    icon: Shield,
    defaults: { enabled: false, intervalHours: 24, config: { failedLoginsPerDay: 30, notifyWhenQuiet: false } },
    fields: [
      { key: 'failedLoginsPerDay', label: 'حد محاولات الدخول الفاشلة في اليوم', min: 1, max: 100000 },
    ],
  },
  backup: {
    label: 'نسخ احتياطي',
    sub: 'جدول Firestore يومي',
    about: 'ينشئ جدول نسخ احتياطي يومي لقاعدة البيانات، وإيقافه بيحذف الجدول. النسخ الموجودة تفضل لحد ما تنتهي مدة الاحتفاظ بيها.',
    icon: Database,
    defaults: { enabled: false, intervalHours: 24, config: { retentionDays: 7 } },
    fields: [{ key: 'retentionDays', label: 'مدة الاحتفاظ بالنسخ (أيام)', min: 1, max: 98 }],
    note: 'النسخ الاحتياطية بتتحسب على مساحة التخزين في Firebase، وده بيضيف تكلفة صغيرة حسب حجم البيانات.',
  },
  monitoring: {
    label: 'مراقبة الاستهلاك',
    sub: 'قراءات وكتابات Firestore',
    about: 'يقارن قراءات وكتابات اليوم بالحدود اللي تحددها، وينبّهك على تليجرام لما تقرّب من الحد. التنبيه ما بيتكررش قبل انتهاء فترة الهدوء.',
    icon: Gauge,
    defaults: { enabled: false, intervalHours: 6, config: { readsPerDay: 40000, writesPerDay: 16000, cooldownHours: 12 } },
    fields: [
      { key: 'readsPerDay', label: 'حد القراءات في اليوم', min: 1, max: 100000000 },
      { key: 'writesPerDay', label: 'حد الكتابات في اليوم', min: 1, max: 100000000 },
      { key: 'cooldownHours', label: 'فترة الهدوء بين التنبيهات (ساعات)', min: 1, max: 168 },
    ],
  },
  digest: {
    label: 'الملخص الدوري',
    sub: 'تقرير على تليجرام',
    about: 'يبعت لك ملخص: عدد المدرسين والطلاب، وطلبات الترقية، وتذاكر الدعم المفتوحة، والباقات اللي قربت تنتهي.',
    icon: Newspaper,
    defaults: { enabled: false, intervalHours: 24, config: { lookbackDays: 7, expiringWithinDays: 7 } },
    fields: [
      { key: 'lookbackDays', label: 'فترة الملخص (أيام)', min: 1, max: 90 },
      { key: 'expiringWithinDays', label: 'تنبيه الباقات اللي تنتهي خلال (أيام)', min: 1, max: 90 },
    ],
  },
  planExpiry: {
    label: 'انتهاء الباقات',
    sub: 'تذكير وتخفيض تلقائي',
    about: 'يفحص الباقات المدفوعة اللي قربت تنتهي أو دخلت فترة السماح، ويبعت لك تقرير على تليجرام. ولو فعّلت التخفيض التلقائي، أي باقة تتجاوز فترة السماح بترجع تلقائي لـ FREE.',
    icon: CalendarClock,
    defaults: { enabled: false, intervalHours: 24, config: { remindWithinDays: 7, graceDays: 3, autoDowngrade: false } },
    fields: [
      { key: 'remindWithinDays', label: 'التنبيه قبل الانتهاء (أيام)', min: 1, max: 60 },
      { key: 'graceDays', label: 'فترة السماح بعد الانتهاء (أيام)', min: 0, max: 30 },
      { key: 'autoDowngrade', label: 'تخفيض تلقائي لباقة FREE بعد فترة السماح', min: 0, max: 1, kind: 'bool' },
    ],
    note: 'التخفيض التلقائي مقفول افتراضيًا عشان تتأكد من القائمة على تليجرام الأول.',
  },
  examAutoFinalize: {
    label: 'إغلاق ونشر الامتحانات',
    sub: 'فحص كل ساعة',
    about: 'يقفل المحاولات المفتوحة اللي وقتها خلص بـ auto_timeout ويحسب درجتها من إجابات السيرفر، وينشر نتائج الامتحانات المضبوطة على «بعد الإغلاق» تلقائيًا (مع ترك الأسئلة المقالية معلّقة للمدرس).',
    icon: GraduationCap,
    defaults: { enabled: false, intervalHours: 1, config: { autoPublishAfterClose: true, lookbackDays: 7 } },
    fields: [
      { key: 'lookbackDays', label: 'نطاق فحص الامتحانات المنتهية (أيام)', min: 1, max: 60 },
      { key: 'autoPublishAfterClose', label: 'نشر نتائج امتحانات (بعد الإغلاق) تلقائيًا عند عدم وجود مقالي', min: 0, max: 1, kind: 'bool' },
    ],
  },
  planAlerts: {
    event: true,
    label: 'تنبيه طلب ترقية',
    sub: 'فوري على تليجرام',
    about: 'أول ما مدرس يبعت طلب ترقية باقة، بتوصلك رسالة فورية على تليجرام الإدارة. إيقافه بيوقف الرسائل دي بس، والطلبات نفسها بتفضل ظاهرة في لوحة الإدارة.',
    icon: Inbox,
    defaults: { enabled: true, intervalHours: 24, config: {} },
    fields: [],
  },
  supportAlerts: {
    event: true,
    label: 'تنبيه تذكرة دعم',
    sub: 'فوري على تليجرام',
    about: 'أول ما حد يفتح تذكرة دعم فني، بتوصلك رسالة فورية على تليجرام الإدارة. إيقافه بيوقف الرسائل دي بس، والتذاكر نفسها بتفضل ظاهرة في لوحة الإدارة.',
    icon: LifeBuoy,
    defaults: { enabled: true, intervalHours: 24, config: {} },
    fields: [],
  },
  marketplaceAlerts: {
    event: true,
    label: 'تنبيهات السحب والكاش',
    sub: 'فوري على تليجرام',
    about: 'رسالة فورية على تليجرام الإدارة أول ما مدرس يطلب سحب أرباح، أو لما مديونية عمولة الكاش توصل 80% من الحد أو يتوقف تلقائيًا من الدليل.',
    icon: Wallet,
    defaults: { enabled: true, intervalHours: 24, config: {} },
    fields: [],
  },
};

const REPO = 'https://github.com/marwandesouqhi-ai/Nexora-Edu/actions/workflows';
const EXTERNAL: Record<string, { label: string; sub: string; about: string; icon: Icon; file: string }> = {
  audit: {
    label: 'فحص المكتبات',
    sub: 'npm audit كل أسبوع',
    about: 'بيشتغل على GitHub كل أسبوع، ويفشل لو لقى ثغرة عالية في مكتبات الموقعين أو الدوال. للتحكم فيه افتح GitHub Actions: منه تقدر تشغّله أو توقفه.',
    icon: Bug,
    file: 'security-audit.yml',
  },
  e2e: {
    label: 'اختبار E2E ليلي',
    sub: 'محاكي Firebase كل ليلة',
    about: 'بيشتغل على GitHub كل ليلة: بيبني الموقعين، ويجرب التسجيل وإضافة طالب والمالية وماسح QR ومعاينة الأدمن على المحاكى. للتحكم فيه افتح GitHub Actions.',
    icon: FlaskConical,
    file: 'e2e-nightly.yml',
  },
};

interface Node { id: string; kind: Kind; x: number; y: number; label: string; sub: string; icon: Icon }
const NODES: Node[] = [
  { id: 'sched', kind: 'trigger', x: 110, y: 150, label: 'الجدولة', sub: 'كل ساعة', icon: Clock },
  { id: 'manual', kind: 'trigger', x: 110, y: 350, label: 'تشغيل يدوي', sub: 'من هنا', icon: Hand },
  { id: 'evt', kind: 'trigger', x: 110, y: 500, label: 'حدث جديد', sub: 'طلب أو تذكرة', icon: Send },
  { id: 'ghcron', kind: 'trigger', x: 110, y: 1060, label: 'جدولة GitHub', sub: 'أسبوعي / ليلي', icon: GitBranch },
  ...(Object.keys(AUTOS) as AutoId[]).map((id, i) => ({ id, kind: 'auto' as const, x: 450, y: 60 + i * 110, label: AUTOS[id].label, sub: AUTOS[id].sub, icon: AUTOS[id].icon })),
  { id: 'audit', kind: 'external', x: 330, y: 1060, label: EXTERNAL.audit.label, sub: EXTERNAL.audit.sub, icon: Bug },
  { id: 'e2e', kind: 'external', x: 570, y: 1060, label: EXTERNAL.e2e.label, sub: EXTERNAL.e2e.sub, icon: FlaskConical },
  { id: 'telegram', kind: 'sink', x: 860, y: 120, label: 'تليجرام الإدارة', sub: 'تنبيهات', icon: Send },
  { id: 'backups', kind: 'sink', x: 860, y: 240, label: 'نسخ Firestore', sub: 'تخزين', icon: Database },
  { id: 'log', kind: 'sink', x: 860, y: 360, label: 'سجل التشغيل', sub: 'آخر نتيجة', icon: ScrollText },
  { id: 'github', kind: 'sink', x: 860, y: 1060, label: 'تقرير GitHub', sub: 'Actions', icon: GitBranch },
];
const EDGES: [string, string][] = [
  ['sched', 'security'], ['sched', 'backup'], ['sched', 'monitoring'], ['sched', 'digest'], ['sched', 'planExpiry'], ['sched', 'examAutoFinalize'],
  ['manual', 'security'], ['manual', 'backup'], ['manual', 'monitoring'], ['manual', 'digest'], ['manual', 'planExpiry'], ['manual', 'examAutoFinalize'],
  ['security', 'telegram'], ['monitoring', 'telegram'], ['digest', 'telegram'], ['planExpiry', 'telegram'], ['examAutoFinalize', 'telegram'],
  ['planAlerts', 'telegram'], ['supportAlerts', 'telegram'], ['marketplaceAlerts', 'telegram'],
  ['evt', 'planAlerts'], ['evt', 'supportAlerts'], ['evt', 'marketplaceAlerts'], ['backup', 'backups'],
  ['security', 'log'], ['backup', 'log'], ['monitoring', 'log'], ['digest', 'log'], ['planExpiry', 'log'], ['examAutoFinalize', 'log'],
  ['ghcron', 'audit'], ['ghcron', 'e2e'], ['audit', 'github'], ['e2e', 'github'],
];
const W = 1000;
const H = 1160;
const NW = 190;
const NH = 66;
const Z: Record<Kind, number> = { trigger: 26, auto: 64, external: 44, sink: 48 };
const byId = new Map(NODES.map((n) => [n.id, n]));
const INTERVALS = [1, 6, 12, 24, 72, 168];
const isAuto = (id: string): id is AutoId => id in AUTOS;

function useAutomations() {
  const [map, setMap] = useState<Partial<Record<AutoId, Settings>>>({});
  const [err, setErr] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(
    () =>
      onSnapshot(
        collection(db, 'platform_automations'),
        (snap) => {
          const next: Partial<Record<AutoId, Settings>> = {};
          snap.forEach((d) => {
            if (isAuto(d.id)) next[d.id] = d.data() as Settings;
          });
          setMap(next);
          setErr(false);
          setLoaded(true);
        },
        () => {
          setErr(true);
          setLoaded(true);
        }
      ),
    []
  );
  const get = (id: AutoId): Settings => {
    const s = map[id];
    const d = AUTOS[id].defaults;
    return s ? { ...d, ...s, config: { ...d.config, ...(s.config || {}) } } : d;
  };
  return { get, err, loaded };
}

const statusTone = (s?: string) => (s === 'ok' ? 'ok' : s === 'alert' ? 'warn' : s === 'error' ? 'bad' : 'muted');
const statusWord = (s?: string) => (s === 'ok' ? 'تمام' : s === 'alert' ? 'تنبيه' : s === 'error' ? 'فشل' : 'لم يعمل بعد');
const when = (s: Settings) => {
  const d = s.lastRunAt?.toDate?.();
  return d ? d.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : 'لم يعمل بعد';
};

export function AutomationsPage({ notify, isDark }: PageProps) {
  const { get, err, loaded } = useAutomations();
  const [selected, setSelected] = useState<string>('security');
  const [busy, setBusy] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(900);
  const [view, setView] = useState<'3d' | 'list'>('list');
  const [rot, setRot] = useState({ x: 42, z: -10 });
  const drag = useRef<{ x: number; y: number; rx: number; rz: number; moved: boolean } | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    setBoxW(el.clientWidth);
    return () => ro.disconnect();
  }, [view]);

  const scale = Math.max(0.3, Math.min(0.82, (boxW - 24) / (W + 120)));

  const boxH = Math.round(H * scale * 1.0 + 170);

  const save = async (id: AutoId, patch: Partial<Pick<Settings, 'enabled' | 'intervalHours' | 'config'>>) => {
    const cur = get(id);
    setBusy(id);
    try {
      await setDoc(
        doc(db, 'platform_automations', id),
        { enabled: patch.enabled ?? cur.enabled, intervalHours: patch.intervalHours ?? cur.intervalHours, config: { ...cur.config, ...(patch.config || {}) } },
        { merge: true }
      );
    } catch (e) {
      notify(userMessage(e, 'تعذر حفظ الإعدادات'), 'err');
    } finally {
      setBusy(null);
    }
  };

  const run = async (id: AutoId) => {
    setBusy(id);
    try {
      const res = await httpsCallable<{ id: string }, { status?: string; message?: string }>(functions, 'runAutomation')({ id });
      notify(res.data.message || 'تم التشغيل', res.data.status === 'error' ? 'err' : 'ok');
    } catch (e) {
      notify(userMessage(e, 'تعذر تشغيل الأوتوميشن'), 'err');
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (id: AutoId) => {
    await save(id, { enabled: !get(id).enabled });
    // the backup schedule is applied by a run, so do not wait for the next hourly tick
    if (id === 'backup') await run('backup');
  };

  const onDown = (e: ReactPointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, rx: rot.x, rz: rot.z, moved: false };
  };
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || e.buttons === 0) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    d.moved = true;
    setRot({ x: Math.max(0, Math.min(72, d.rx - dy * 0.3)), z: Math.max(-45, Math.min(45, d.rz + dx * 0.3)) });
  };
  const onUp = () => window.setTimeout(() => (drag.current = null), 0);

  const flowing = (id: string): 'on' | 'off' | 'bad' => {
    if (isAuto(id)) {
      const s = get(id);
      return s.lastStatus === 'error' ? 'bad' : s.enabled ? 'on' : 'off';
    }
    return 'on';
  };
  const edgeState = (a: string, b: string) => {
    const sa = flowing(a);
    const sb = flowing(b);
    return sa === 'bad' || sb === 'bad' ? 'bad' : sa === 'off' || sb === 'off' ? 'off' : 'on';
  };

  const sel = byId.get(selected);
  const accentHex = isDark ? '#3B82F6' : '#1D4ED8';
  const roseHex = isDark ? '#FBBF24' : '#D97706';
  const warmHex = isDark ? '#FDBA74' : '#F97316';
  const mutedHex = isDark ? '#71717A' : '#A1A1AA';
  const stroke = { on: accentHex, off: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(24,24,27,0.14)', bad: '#F43F5E' };

  const scene = (
    <div
      ref={boxRef}
      dir="ltr"
      className="relative overflow-hidden rounded-[24px] glass-card touch-none select-none cursor-grab active:cursor-grabbing"
      style={{ height: boxH, perspective: 1800 }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerLeave={onUp}
      onClickCapture={(e) => {
        if (drag.current?.moved) e.stopPropagation();
      }}
      aria-label="خريطة الأوتوميشن ثلاثية الأبعاد. اسحب لتدويرها."
    >
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          marginTop: -H / 2,
          width: W,
          height: H,
          marginLeft: -W / 2,
          transformStyle: 'preserve-3d',
          transform: `scale(${scale}) rotateX(${rot.x}deg) rotateZ(${rot.z}deg)`,
          transformOrigin: '50% 50%',
          transition: drag.current ? 'none' : 'transform 0.25s ease-out',
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 24,
            backgroundImage: `linear-gradient(${isDark ? 'rgba(251, 146, 60, 0.07)' : 'rgba(234, 88, 12, 0.06)'} 1px, transparent 1px), linear-gradient(90deg, ${isDark ? 'rgba(251, 146, 60, 0.07)' : 'rgba(234, 88, 12, 0.06)'} 1px, transparent 1px)`,
            backgroundSize: '40px 40px',
            border: '1px solid var(--glass-border)',
          }}
        />
        <svg width={W} height={H} style={{ position: 'absolute', inset: 0, overflow: 'visible' }} aria-hidden="true">
          {EDGES.map(([a, b]) => {
            const A = byId.get(a)!;
            const B = byId.get(b)!;
            const x1 = A.x + NW / 2;
            const x2 = B.x - NW / 2;
            const dx = Math.max(60, Math.abs(x2 - x1) / 2);
            const st = edgeState(a, b);
            return (
              <path
                key={`${a}-${b}`}
                d={`M${x1},${A.y} C${x1 + dx},${A.y} ${x2 - dx},${B.y} ${x2},${B.y}`}
                fill="none"
                stroke={stroke[st]}
                strokeWidth={st === 'on' ? 2.5 : 1.5}
                strokeDasharray={st === 'on' ? '8 8' : '3 6'}
                className={st === 'on' ? 'nx-flow' : undefined}
                opacity={st === 'off' ? 0.7 : 0.95}
              />
            );
          })}
        </svg>
        {NODES.map((n) => {
          const on = isAuto(n.id) ? get(n.id).enabled : null;
          const Icon = n.icon;
          const active = selected === n.id;
          const tone = isAuto(n.id) ? (get(n.id).lastStatus === 'error' ? '#F43F5E' : on ? accentHex : mutedHex) : n.kind === 'external' ? roseHex : warmHex;
          return (
            <Fragment key={n.id}>
              <div
                aria-hidden="true"
                style={{ pointerEvents: 'none', position: 'absolute', left: n.x - NW / 2 + 6, top: n.y - NH / 2 + 8, width: NW, height: NH, borderRadius: 16, background: 'rgba(0,0,0,0.28)', filter: 'blur(8px)' }}
              />
              <button
                type="button"
                onClick={() => setSelected(n.id)}
                aria-pressed={active}
                aria-label={`${n.label} — ${n.sub}${on === null ? '' : on ? ' (يعمل)' : ' (متوقف)'}`}
                className="bg-[var(--glass-bg-strong)] text-[var(--text-main)] backdrop-blur-xl flex items-center gap-2.5 px-3 text-start cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                style={{
                  position: 'absolute',
                  left: n.x - NW / 2,
                  top: n.y - NH / 2,
                  width: NW,
                  height: NH,
                  borderRadius: 16,
                  border: `2px solid ${active ? accentHex : tone}`,
                  boxShadow: active ? `0 0 0 3px ${tone}44, 0 12px 28px ${tone}55` : `0 8px 18px ${tone}33`,
                  transform: `translateZ(${Z[n.kind] + (active ? 22 : 0)}px)`,
                  transition: 'transform 0.2s ease, box-shadow 0.2s ease',
                  opacity: on === false ? 0.85 : 1,
                }}
              >
                <span className="grid place-items-center rounded-xl shrink-0" style={{ width: 34, height: 34, background: `${tone}22`, color: tone }}>
                  <Icon className="w-[18px] h-[18px]" />
                </span>
                <span className="min-w-0 leading-tight" dir="rtl">
                  <span className="block text-[13px] font-extrabold truncate">{n.label}</span>
                  <span className="block text-[10.5px] opacity-70 truncate">{n.sub}</span>
                </span>
                {on !== null ? (
                  <span aria-hidden="true" className="ms-auto shrink-0 rounded-full" style={{ width: 10, height: 10, background: tone, boxShadow: on ? `0 0 10px ${tone}` : 'none' }} />
                ) : null}
              </button>
            </Fragment>
          );
        })}
      </div>
      <div className="absolute bottom-2 start-2 flex gap-1.5" dir="rtl">
        <button type="button" className={ghostBtn} onClick={() => setRot({ x: 42, z: -10 })}>
          <RotateCcw className="w-3.5 h-3.5 inline ms-1" />
          إعادة الوضع
        </button>
        <button type="button" className={ghostBtn} onClick={() => setRot({ x: 0, z: 0 })}>
          عرض مسطّح
        </button>
      </div>
      <p className="absolute top-2 end-3 text-[10.5px] opacity-60" dir="rtl">اسحب للتدوير</p>
    </div>
  );

  const panel = (id: string) => {
    if (isAuto(id)) {
      const def = AUTOS[id];
      const s = get(id);
      return (
        <div className="space-y-4" dir="rtl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-extrabold">{def.label}</h3>
              <p className="text-xs opacity-70 mt-1 leading-6">{def.about}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={s.enabled}
              aria-label={`تشغيل ${def.label}`}
              disabled={busy === id}
              onClick={() => void toggle(id)}
              className={`relative shrink-0 w-14 h-8 rounded-full transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60 ${s.enabled ? 'accent-btn' : 'bg-black/15 dark:bg-white/15'}`}
            >
              <span className={`absolute top-1 w-6 h-6 rounded-full bg-white shadow transition-all ${s.enabled ? 'end-1' : 'start-1'}`} />
            </button>
          </div>
          {def.note ? <p className="text-[11.5px] rounded-xl p-3 bg-amber-50 text-amber-800 dark:bg-amber-900/20 dark:text-amber-200 leading-6">{def.note}</p> : null}
          {def.event ? null : (
          <label className="block text-xs font-bold">
            التكرار
            <select
              className={`${inputCls} mt-1`}
              value={s.intervalHours}
              disabled={busy === id}
              onChange={(e) => void save(id, { intervalHours: Number(e.target.value) })}
            >
              {Array.from(new Set([...INTERVALS, s.intervalHours])).sort((a, b) => a - b).map((h) => (
                <option key={h} value={h}>
                  {h === 1 ? 'كل ساعة' : h < 24 ? `كل ${h} ساعات` : h === 24 ? 'كل يوم' : h === 168 ? 'كل أسبوع' : `كل ${h} ساعة`}
                </option>
              ))}
            </select>
          </label>
          )}
          {def.fields.map((f) =>
            f.kind === 'bool' ? (
              <label key={f.key} className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input type="checkbox" checked={s.config[f.key] === true} onChange={(e) => void save(id, { config: { [f.key]: e.target.checked } })} />
                {f.label}
              </label>
            ) : (
              <label key={f.key} className="block text-xs font-bold">
                {f.label}
                <input
                  key={`${f.key}-${String(s.config[f.key])}`}
                  type="number"
                  min={f.min}
                  max={f.max}
                  className={`${inputCls} mt-1`}
                  defaultValue={Number(s.config[f.key])}
                  onBlur={(e) => {
                    const v = Math.round(Number(e.target.value));
                    if (Number.isFinite(v) && v >= f.min && v <= f.max && v !== s.config[f.key]) void save(id, { config: { [f.key]: v } });
                    else e.target.value = String(s.config[f.key]);
                  }}
                />
              </label>
            )
          )}
          {def.event ? <p className="text-xs opacity-70">{s.enabled ? 'يعمل: الرسائل بتوصل فورًا.' : 'متوقف: مفيش رسائل بتتبعت.'}</p> : (<>
          <div className={`${cardCls} p-3 space-y-1.5 text-xs`}>
            <div className="flex items-center justify-between">
              <span className="font-bold">آخر تشغيل</span>
              <Badge tone={statusTone(s.lastStatus)}>{statusWord(s.lastStatus)}</Badge>
            </div>
            <p className="opacity-70">{when(s)}</p>
            {s.lastMessage ? <p className="leading-6">{s.lastMessage}</p> : null}
            {s.lastDelivery === 'no-telegram' ? <p className="text-amber-600">تليجرام الإدارة مش مربوط، فالتنبيه ما اتبعتش.</p> : null}
            {s.lastDelivery === 'failed' ? <p className="text-red-600">تعذر إرسال التنبيه على تليجرام.</p> : null}
          </div>
          <button type="button" className={primaryBtn} disabled={busy === id} onClick={() => void run(id)}>
            <Play className="w-4 h-4" />
            {busy === id ? 'جارٍ التشغيل…' : 'تشغيل الآن'}
          </button>
          </>)}
        </div>
      );
    }
    const ext = EXTERNAL[id];
    if (ext) {
      return (
        <div className="space-y-3" dir="rtl">
          <h3 className="text-base font-extrabold">{ext.label}</h3>
          <p className="text-xs opacity-70 leading-6">{ext.about}</p>
          <a className={`${primaryBtn} inline-flex`} href={`${REPO}/${ext.file}`} target="_blank" rel="noopener noreferrer">
            فتح في GitHub Actions
          </a>
        </div>
      );
    }
    return (
      <div className="space-y-2" dir="rtl">
        <h3 className="text-base font-extrabold">{sel?.label}</h3>
        <p className="text-xs opacity-70 leading-6">
          {id === 'evt' ? 'طلب ترقية أو تذكرة دعم جديدة بتشغّل التنبيه فورًا بدون انتظار الجدولة.' : id === 'sched' ? 'دالة بتشتغل كل ساعة وتشغّل كل أوتوميشن مفعّل وجه ميعاده.' : id === 'manual' ? 'زر «تشغيل الآن» في كل أوتوميشن بيشغّله فورًا حتى لو متوقف.' : id === 'telegram' ? 'التنبيهات بتوصل لحسابات تليجرام الإدارة المربوطة.' : id === 'backups' ? 'نسخ قاعدة البيانات الاحتياطية في Firebase.' : id === 'log' ? 'آخر نتيجة لكل أوتوميشن بتتسجل في platform_automations، وبتظهر هنا.' : 'نتيجة آخر تشغيل على GitHub Actions.'}
        </p>
      </div>
    );
  };

  const list = (
    <div className="grid gap-3 sm:grid-cols-2" dir="rtl">
      {(Object.keys(AUTOS) as AutoId[]).map((id) => {
        const def = AUTOS[id];
        const s = get(id);
        const Icon = def.icon;
        return (
          <button key={id} type="button" onClick={() => setSelected(id)} className={`${cardCls} p-3 text-start flex items-center gap-3 cursor-pointer ${selected === id ? 'ring-2 ring-[var(--accent)]' : ''}`}>
            <Icon className="w-5 h-5 text-[var(--accent)]" />
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-extrabold">{def.label}</span>
              <span className="block text-[11px] opacity-70">{!loaded ? '…' : <>{s.enabled ? 'يعمل' : 'متوقف'}{def.event ? '' : ` • ${statusWord(s.lastStatus)}`}</>}</span>
            </span>
          </button>
        );
      })}
      {Object.entries(EXTERNAL).map(([id, ext]) => (
        <button key={id} type="button" onClick={() => setSelected(id)} className={`${cardCls} p-3 text-start flex items-center gap-3 cursor-pointer ${selected === id ? 'ring-2 ring-[#FBBF24]' : ''}`}>
          <ext.icon className="w-5 h-5 text-[#FBBF24]" />
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-extrabold">{ext.label}</span>
            <span className="block text-[11px] opacity-70">على GitHub</span>
          </span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <style>{`
        @keyframes nx-dash { to { stroke-dashoffset: -32; } }
        .nx-flow { animation: nx-dash 1.1s linear infinite; }
        @media (prefers-reduced-motion: reduce) { .nx-flow { animation: none; } }
      `}</style>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Workflow className="w-6 h-6 text-[var(--accent)]" />
          <div>
            <h2 className="text-lg font-extrabold">الأوتوميشن</h2>
            <p className="text-xs opacity-70">كل أوتوميشن متوقف لحد ما تشغّله. الإعدادات والنتائج بتتحدّث لحظيًا.</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" className={ghostBtn} aria-pressed={view === '3d'} onClick={() => setView('3d')}>
            <Box className="w-3.5 h-3.5 inline ms-1" />
            ثلاثي الأبعاد
          </button>
          <button type="button" className={ghostBtn} aria-pressed={view === 'list'} onClick={() => setView('list')}>
            <List className="w-3.5 h-3.5 inline ms-1" />
            قائمة
          </button>
        </div>
      </div>
      {err ? <p role="alert" className="text-xs rounded-xl p-3 bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300">تعذر تحميل إعدادات الأوتوميشن. تأكد إنك مسجّل بحساب المالك.</p> : null}
      <div className="grid gap-4 lg:grid-cols-[1fr_340px] items-start">
        <div className="min-w-0">{view === '3d' ? scene : list}</div>
        <aside className={`${cardCls} p-4`} aria-live="polite">
          {panel(selected)}
        </aside>
      </div>
    </div>
  );
}
