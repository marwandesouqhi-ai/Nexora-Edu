import { useEffect, useState } from 'react';
import { BellOff, BellRing, MessageSquare } from 'lucide-react';
import type { TeacherMessage } from '../lib/accountApi';
import { accountPushOn, disableAccountPush, enableAccountPush, pushPossible } from '../lib/accountPush';
import { formatCairoDateTime } from '../lib/utils';

const muted = 'text-xs text-slate-500 dark:text-slate-400';
const FIRST = 3;

/** What the teachers wrote to the groups, newest first. */
export function MessageList({ items }: { items: (TeacherMessage & { who?: string })[] }) {
  const [all, setAll] = useState(false);
  if (!items.length) return <p className={muted}>مفيش رسايل آخر شهر.</p>;
  return (
    <>
      <ul className="divide-y divide-[var(--glass-border)] text-xs">
        {(all ? items : items.slice(0, FIRST)).map((m) => (
          <li key={m.id} className="py-2.5 space-y-1">
            <b dir="auto" className="block text-sm">{m.title}</b>
            <p dir="auto" className="whitespace-pre-line break-words leading-relaxed">{m.body}</p>
            <span className={`${muted} block`}>{[m.who || m.sender, m.groupName === 'الكل' ? 'كل المجموعات' : m.groupName, formatCairoDateTime(new Date(m.at))].filter(Boolean).join(' • ')}</span>
          </li>
        ))}
      </ul>
      {items.length > FIRST ? (
        <button type="button" onClick={() => setAll(!all)} className="min-h-9 text-xs font-bold text-[var(--accent)] cursor-pointer">{all ? 'عرض أقل' : `عرض كل الرسايل (${items.length})`}</button>
      ) : null}
    </>
  );
}

/** The messages with the switch that sends them to this device, also when the site is closed. */
export function TeacherMessages({ uid, recordIds, items, className }: { uid: string; recordIds: string[]; items: (TeacherMessage & { who?: string })[]; className: string }) {
  const [on, setOn] = useState(() => accountPushOn(uid));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const key = [...recordIds].sort().join('|');

  // a new teacher or a renewed push address: tell the server again (nothing is sent when nothing changed)
  useEffect(() => {
    if (key && accountPushOn(uid)) void enableAccountPush(uid, key.split('|')).catch(() => undefined);
  }, [uid, key]);

  const toggle = async () => {
    setBusy(true);
    setNote(null);
    try {
      if (on) await disableAccountPush();
      else await enableAccountPush(uid, recordIds);
      setOn(!on);
      setNote({ ok: true, text: on ? 'الإشعارات اتقفلت على الجهاز ده.' : 'تمام. الرسايل هتوصلك على الجهاز ده حتى لو الموقع مقفول.' });
    } catch (e) {
      const own = e instanceof Error && !('code' in e) && /[ء-ي]/.test(e.message);
      setNote({ ok: false, text: own ? (e as Error).message : 'تعذر حفظ الإشعارات دلوقتي. جرّب تاني.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`${className} space-y-2`} aria-label="رسايل المدرسين">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-black text-sm flex items-center gap-2"><MessageSquare className="w-4 h-4 text-[var(--accent)]" /> رسايل المدرسين</h2>
        {pushPossible() ? (
          <button type="button" disabled={busy} onClick={() => void toggle()} className="min-h-9 px-3 rounded-lg text-[11px] font-bold bg-[var(--glass-bg-soft)] cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5">
            {on ? <BellOff className="w-3.5 h-3.5" /> : <BellRing className="w-3.5 h-3.5" />}
            {busy ? 'لحظة...' : on ? 'إيقاف الإشعارات' : 'فعّل الإشعارات'}
          </button>
        ) : null}
      </div>
      {note ? <p role={note.ok ? 'status' : 'alert'} className={`text-xs font-bold ${note.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-600 dark:text-red-400'}`}>{note.text}</p> : null}
      <MessageList items={items} />
    </section>
  );
}
