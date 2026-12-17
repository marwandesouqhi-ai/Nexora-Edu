import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { Activity, ExternalLink, RefreshCw } from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { fmtNum } from './derive';
import type { PageProps } from './pageTypes';
import { Badge, cardCls, ghostBtn } from './ui';
import UsageCard from './UsageCard';
import { TeacherUsageMonitor } from './TeacherUsageMonitor';

type Level = 'ok' | 'warn' | 'bad';
interface Check { id: string; label: string; level: Level; detail: string; ms?: number }

const POLL_MS = 15_000;
const HISTORY = 40;
const PROJECT = 'gen-lang-client-0125290990';
const TONE = { ok: 'ok', warn: 'warn', bad: 'bad' } as const;
const WORD = { ok: 'يعمل', warn: 'بطيء', bad: 'متوقف' } as const;

const timed = async <T,>(fn: () => Promise<T>): Promise<{ ms: number; value?: T; error?: unknown }> => {
  const t0 = performance.now();
  try {
    const value = await fn();
    return { ms: Math.round(performance.now() - t0), value };
  } catch (error) {
    return { ms: Math.round(performance.now() - t0), error };
  }
};

const grade = (ms: number, slow: number): Level => (ms > slow * 2 ? 'bad' : ms > slow ? 'warn' : 'ok');

const probeImage = (url: string, timeoutMs = 6000): Promise<void> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    const timer = window.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      reject(new Error('timeout'));
    }, timeoutMs);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve();
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('load-failed'));
    };
    img.src = url;
  });

async function runChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const online = navigator.onLine;
  out.push({ id: 'net', label: 'اتصال الإنترنت', level: online ? 'ok' : 'bad', detail: online ? 'متصل' : 'لا يوجد اتصال' });

  const fs = await timed(() => getDoc(doc(db, 'platform_settings', 'payment')));
  out.push({
    id: 'fs',
    label: 'قاعدة البيانات (Firestore)',
    level: fs.error ? 'bad' : grade(fs.ms, 800),
    detail: fs.error ? 'فشلت القراءة' : `قراءة ناجحة`,
    ms: fs.ms,
  });

  const user = auth.currentUser;
  if (!user) {
    out.push({ id: 'auth', label: 'المصادقة (Auth)', level: 'bad', detail: 'لا توجد جلسة' });
  } else {
    const tk = await timed(() => user.getIdTokenResult(true));
    const exp = tk.value ? new Date(tk.value.expirationTime).toLocaleTimeString('ar-EG') : '';
    out.push({
      id: 'auth',
      label: 'المصادقة (Auth)',
      level: tk.error ? 'bad' : grade(tk.ms, 1200),
      detail: tk.error ? 'فشل تجديد الرمز' : `الرمز صالح حتى ${exp}`,
      ms: tk.ms,
    });
  }

  for (const [id, label, url] of [
    ['host-app', 'استضافة بوابة المدرسين', 'https://nexora-edu-app.web.app/favicon-32.png'],
    ['host-admin', 'استضافة لوحة المالك', 'https://nexora-edu-admin.web.app/favicon-32.png'],
  ] as const) {
    const r = await timed(() => probeImage(`${url}?_=${Date.now()}`));
    out.push({ id, label, level: r.error ? 'bad' : grade(r.ms, 1000), detail: r.error ? 'لا استجابة' : 'تستجيب', ms: r.ms });
  }
  return out;
}

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <div className="h-8" />;
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => `${(i / (HISTORY - 1)) * 100},${30 - (v / max) * 28}`).join(' ');
  return (
    <svg viewBox="0 0 100 32" className="w-full h-8" preserveAspectRatio="none" aria-hidden>
      <polyline points={pts} fill="none" stroke="#10B981" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function StatusPage({ data, go }: PageProps) {
  const [checks, setChecks] = useState<Check[]>([]);
  const [last, setLast] = useState<Date | null>(null);
  const [live, setLive] = useState(true);
  const [busy, setBusy] = useState(false);
  const hist = useRef<Record<string, number[]>>({});
  const [, force] = useState(0);

  const tick = useCallback(async () => {
    setBusy(true);
    const res = await runChecks();
    for (const c of res) {
      if (c.ms !== undefined) hist.current[c.id] = [...(hist.current[c.id] ?? []), c.ms].slice(-HISTORY);
    }
    setChecks(res);
    setLast(new Date());
    setBusy(false);
    force((n) => n + 1);
  }, []);

  useEffect(() => {
    void tick();
    if (!live) return;
    const id = window.setInterval(() => { if (!document.hidden) void tick(); }, POLL_MS);
    const onOnline = () => void tick();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOnline);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOnline);
    };
  }, [live, tick]);

  const worst: Level = checks.some((c) => c.level === 'bad') ? 'bad' : checks.some((c) => c.level === 'warn') ? 'warn' : 'ok';
  const openTickets = data.tickets.filter((t) => t.status !== 'RESOLVED').length;
  const pendingReq = data.planRequests.filter((r) => r.status === 'PENDING').length;
  const expired = data.workspaces.filter((w) => {
    const d = w.planExpiresAt as { toDate?: () => Date } | undefined;
    return d?.toDate && d.toDate() < new Date();
  }).length;
  const gc = `https://console.cloud.google.com`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
          <Activity className="w-5 h-5 text-[#10B981]" /> حالة النظام
          {checks.length ? <Badge tone={TONE[worst]}>{worst === 'ok' ? 'كل الخدمات تعمل' : worst === 'warn' ? 'أداء متأثر' : 'يوجد عطل'}</Badge> : null}
        </h1>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          {last ? <span>آخر فحص {last.toLocaleTimeString('ar-EG')}</span> : null}
          <button className={ghostBtn} onClick={() => setLive((v) => !v)}>
            <span className={`inline-block w-2 h-2 rounded-full me-1.5 ${live ? 'bg-[#10B981] animate-pulse' : 'bg-slate-400'}`} />
            {live ? 'مباشر (كل 15 ث)' : 'متوقف'}
          </button>
          <button
            type="button"
            aria-label="فحص حالة الخدمات الآن"
            title="فحص الآن"
            className={ghostBtn}
            disabled={busy}
            onClick={() => void tick()}
          >
            <RefreshCw className={`w-3.5 h-3.5 inline ${busy ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {checks.map((c) => (
          <div key={c.id} className={`${cardCls} p-5 space-y-2`}>
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm text-slate-900 dark:text-white">{c.label}</span>
              <Badge tone={TONE[c.level]}>{WORD[c.level]}</Badge>
            </div>
            <div className="text-xs text-slate-500">
              {c.detail}
              {c.ms !== undefined ? <b className="ms-2 text-slate-800 dark:text-slate-100">{fmtNum(c.ms)} ms</b> : null}
            </div>
            <Spark values={hist.current[c.id] ?? []} />
          </div>
        ))}
      </div>

      <div className={`${cardCls} p-5 grid grid-cols-2 md:grid-cols-4 gap-4 text-center`}>
        {[
          ['تذاكر دعم مفتوحة', openTickets],
          ['طلبات ترقية معلّقة', pendingReq],
          ['باقات منتهية', expired],
          ['مدرسون/سناتر', data.workspaces.length],
        ].map(([l, v]) => (
          <div key={String(l)}>
            <div className="text-2xl font-black text-slate-900 dark:text-white">{fmtNum(Number(v))}</div>
            <div className="text-[11px] text-slate-500">{l}</div>
          </div>
        ))}
      </div>

      <UsageCard />

      <TeacherUsageMonitor
        workspaces={data.workspaces}
        summaries={data.workspaceSummaries}
        onInspectTeacher={(code) => go('teachers', code)}
      />

      <div className={`${cardCls} p-5 space-y-2`}>
        <h2 className="font-black text-sm text-slate-900 dark:text-white">مراقبة متقدمة (Google Cloud)</h2>
        <p className="text-xs text-slate-500">الحصة، أخطاء Cloud Functions، والتكلفة لا يمكن قياسها من المتصفح:</p>
        <div className="flex flex-wrap gap-2">
          {[
            ['سجلات Functions', `${gc}/functions/list?project=${PROJECT}`],
            ['Firestore Usage', `${gc}/firestore/databases?project=${PROJECT}`],
            ['Monitoring', `${gc}/monitoring?project=${PROJECT}`],
            ['الفوترة', `${gc}/billing`],
          ].map(([l, u]) => (
            <a key={l} href={u} target="_blank" rel="noopener noreferrer" className={ghostBtn}>
              {l} <ExternalLink className="w-3 h-3 inline ms-1" />
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
