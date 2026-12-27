import { useEffect, useMemo, useState } from 'react';
import { signOutAccount } from '../lib/accountPush';
import { CheckCircle2, GraduationCap, Loader2 } from 'lucide-react';
import { fetchChildren, pendingInvite, previewInvite, redeemInvite, type InvitePreview } from '../lib/accountApi';
import { examErrorMessage } from '../lib/examApi';
import { withTitle } from '../lib/utils';
import { AccountAuthForm, useAccount } from '../components/AccountAuthForm';
import { AccountShell, accountCard } from '../components/AccountShell';

const NEW_CHILD = '';
const foldName = (s: string) =>
  s.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim().toLowerCase();
const sameName = (a: string, b: string) => foldName(a) !== '' && foldName(a) === foldName(b);

/** Opened from a personal invitation: who is inviting whom, sign in, then confirm the link to the existing record. */
export function InviteOnboarding() {
  const token = useMemo(() => new URLSearchParams(window.location.search).get('token')?.trim() || pendingInvite.get(), []);
  const { user, verified, markVerified } = useAccount();
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  const [canRetry, setCanRetry] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [children, setChildren] = useState<{ id: string; name: string }[]>([]);
  const [childId, setChildId] = useState(NEW_CHILD);
  const ready = Boolean(user && verified);
  const uid = ready ? user?.uid : undefined;

  useEffect(() => {
    if (user === undefined) return;
    if (!token) {
      setError('رابط الدعوة ناقص. افتح الرابط كامل زي ما وصلك من المدرس.');
      return;
    }
    let alive = true;
    previewInvite(token)
      .then((p) => {
        if (!alive) return;
        pendingInvite.set(token);
        setInvite(p);
        setError('');
        if (p.kind === 'GUARDIAN' && uid) {
          void fetchChildren(uid)
            .then((c) => {
              if (!alive) return;
              setChildren(c);
              // the same name is most likely the same child; the parent still sees the choice and confirms it
              const same = c.filter((x) => sameName(x.name, p.studentName));
              if (same.length === 1) setChildId(same[0].id);
            })
            .catch(() => undefined);
        }
      })
      .catch((e) => {
        if (!alive) return;
        // only an answer about the invitation itself ends it; a lost connection does not
        const refused = ['functions/not-found', 'functions/failed-precondition', 'functions/invalid-argument'].includes((e as { code?: string }).code ?? '');
        if (refused) pendingInvite.set('');
        setCanRetry(!refused);
        setError(examErrorMessage(e));
      });
    return () => {
      alive = false;
    };
    // asked again after sign-in: the answer then says whether this account is already linked
  }, [token, uid, user === undefined, tries]);

  const acceptInvite = async () => {
    if (!invite) return;
    setBusy(true);
    setError('');
    try {
      await redeemInvite(invite.kind, token, childId || undefined);
      pendingInvite.set('');
      setDone(true);
    } catch (e) {
      setError(examErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const guardian = invite?.kind === 'GUARDIAN';
  const details = invite
    ? [
        ['الطالب', invite.studentName],
        ['المدرس', withTitle(invite.teacherName)],
        ['المادة', invite.subject],
        [invite.groups.length > 1 ? 'المجموعات' : 'المجموعة', invite.groups.join('، ')],
      ].filter(([, v]) => v)
    : [];

  return (
    <AccountShell subtitle={guardian ? 'دعوة ولي الأمر' : 'دعوة الطالب'}>
      {!invite && !error ? (
        <div className={`${accountCard} py-12 flex justify-center`} aria-busy="true">
          <Loader2 className="w-7 h-7 animate-spin text-[var(--accent)]" />
        </div>
      ) : null}

      {invite ? (
        <section className={`${accountCard} space-y-4`}>
          <div className="text-center space-y-2">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center">
              {done ? <CheckCircle2 className="w-6 h-6" /> : <GraduationCap className="w-6 h-6" />}
            </div>
            <h1 className="font-black text-lg">
              {done ? 'تم ربط حسابك بنجاح' : guardian ? `متابعة ${invite.studentName}` : `أهلاً يا ${invite.studentName}`}
            </h1>
            {!done ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {guardian
                  ? 'حساب واحد تتابع منه كل أولادك مع كل مدرسينهم: الحضور والدرجات والواجبات والاشتراكات.'
                  : 'حساب واحد لكل مدرسينك. لو عندك حساب مع مدرس تاني ادخل بنفس الحساب.'}
              </p>
            ) : null}
          </div>
          <dl className="rounded-2xl bg-[var(--glass-bg-soft)] px-4 divide-y divide-[var(--glass-border)]">
            {details.map(([k, v]) => (
              <div key={k} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                <dt className="text-slate-500 dark:text-slate-400">{k}</dt>
                <dd dir="auto" className="font-bold text-end">{v}</dd>
              </div>
            ))}
          </dl>

          {done || invite.alreadyLinked ? (
            <>
              {!done ? <p className="text-sm font-bold text-center text-emerald-700 dark:text-emerald-300">حسابك مربوط بالفعل.</p> : null}
              <a href="/account" className="w-full min-h-12 rounded-xl accent-btn font-black text-sm flex items-center justify-center">
                افتح حسابي
              </a>
            </>
          ) : user === undefined ? null : ready ? (
            <div className="space-y-3">
              {guardian && children.length ? (
                <fieldset className="space-y-2">
                  <legend className="text-xs font-bold mb-1">{invite.studentName} هو نفس حد من أولادك اللي بتتابعهم؟</legend>
                  {[{ id: NEW_CHILD, name: 'لا، ابن/بنت تاني' }, ...children].map((c) => (
                    <label key={c.id || 'new'} className="min-h-11 px-3 rounded-xl bg-[var(--glass-bg-soft)] flex items-center gap-2 text-sm font-bold cursor-pointer">
                      <input type="radio" name="child" checked={childId === c.id} onChange={() => setChildId(c.id)} />
                      <span dir="auto">{c.id ? `أيوه، هو ${c.name}` : c.name}</span>
                    </label>
                  ))}
                </fieldset>
              ) : null}
              <p className="text-xs text-center text-slate-500 dark:text-slate-400">
                داخل بحساب <b dir="ltr">{user?.email}</b>
              </p>
              <button type="button" disabled={busy} onClick={() => void acceptInvite()} className="w-full min-h-12 rounded-xl accent-btn font-black text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {guardian ? 'تأكيد إني ولي الأمر وربط الحساب' : 'تأكيد وربط الحساب'}
              </button>
              <button type="button" disabled={busy} onClick={() => void signOutAccount()} className="w-full min-h-11 text-xs font-bold text-[var(--accent)] cursor-pointer">
                استخدام حساب تاني
              </button>
            </div>
          ) : (
            <AccountAuthForm user={user} onVerified={markVerified} />
          )}
        </section>
      ) : null}
      {error ? (
        <div role="alert" className="rounded-2xl border border-red-500/30 bg-red-50 dark:bg-[#3D161E] p-4 text-sm font-bold text-center text-red-700 dark:text-red-200">
          {error}
        </div>
      ) : null}
      {!invite && error && canRetry ? (
        <button type="button" onClick={() => { setError(''); setTries(tries + 1); }} className="w-full min-h-11 rounded-xl accent-btn text-sm font-black cursor-pointer">
          جرّب تاني
        </button>
      ) : null}
      {!invite && error ? (
        <a href="/account" className="block text-center text-sm font-bold text-[var(--accent)]">
          عندي حساب، ادخل عليه
        </a>
      ) : null}
    </AccountShell>
  );
}
