import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { PartyPopper, Search, Wallet, X } from 'lucide-react';
import { accountCard } from '../components/AccountShell';
import type { Person } from '../lib/accountApi';
import { db } from '../lib/firebase';
import { greeting, isNewAccount, rememberWelcomeHere, saveWelcomeSeen, welcomeSeenHere } from '../lib/welcome';

/** The welcome of a new account: shown once, and again only when it is asked for. */
export function useStudentWelcome(user: User | null | undefined, people: Person[] | null) {
  const [open, setOpen] = useState(false);
  const hasProfile = useRef(false);
  const uid = user?.uid;

  useEffect(() => {
    setOpen(false);
    if (!user || welcomeSeenHere(user.uid) || !isNewAccount(Date.parse(user.metadata.creationTime ?? ''))) return;
    let left = false;
    getDoc(doc(db, 'users', user.uid))
      .then((snap) => {
        if (left) return;
        hasProfile.current = snap.exists();
        // seen on another device, or a teacher who has a welcome on the teacher site
        if (snap.data()?.welcomeSeenAt || snap.data()?.accountMode === 'TEACHER') rememberWelcomeHere(user.uid);
        else setOpen(true);
      })
      .catch(() => undefined);
    return () => {
      left = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const close = () => {
    setOpen(false);
    if (!user || welcomeSeenHere(user.uid)) return;
    if (hasProfile.current) return saveWelcomeSeen(user.uid);
    rememberWelcomeHere(user.uid);
    // A profile fixes what kind of account this is, so one is written only for a student a teacher has linked already.
    const me = people?.find((p) => p.self);
    if (!me) return;
    void setDoc(doc(db, 'users', user.uid), {
      userId: user.uid,
      displayName: (user.displayName || me.name).slice(0, 80),
      email: (user.email ?? '').slice(0, 160),
      accountMode: 'STUDENT',
      webPortalAllowed: false,
      welcomeSeenAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);
  };
  return { open, show: () => setOpen(true), close };
}

export function StudentWelcome({ user, onClose }: { user: User; onClose: () => void }) {
  return (
    <section aria-label="الترحيب" className={`${accountCard} border border-[var(--accent-border)] space-y-4`}>
      <div className="flex items-start gap-3">
        <span className="w-11 h-11 shrink-0 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
          <PartyPopper className="w-5 h-5" aria-hidden="true" />
        </span>
        <div className="flex-1 min-w-0">
          <h2 className="font-black text-base break-words">{greeting(user.displayName, user.email)}</h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mt-1">حسابك جاهز. من هنا تتابع حصصك ودرجاتك وواجباتك مع كل مدرسينك.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="إغلاق الترحيب" className="w-11 h-11 shrink-0 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-[var(--glass-bg-soft)] cursor-pointer">
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
      <p className="rounded-xl bg-[var(--glass-bg-soft)] p-3 text-xs flex items-start gap-2 leading-relaxed">
        <Wallet className="w-4 h-4 shrink-0 mt-0.5 text-[var(--accent)]" aria-hidden="true" />
        <span>الدفع لمدرسك مباشرة: حوّل بـ InstaPay أو محفظة، وابعت صورة الإيصال من حسابك هنا.</span>
      </p>
      <div className="flex flex-wrap gap-2">
        <a href="/explore" className="flex-1 min-h-11 px-4 rounded-xl accent-btn text-sm font-bold inline-flex items-center justify-center gap-2">
          <Search className="w-4 h-4" aria-hidden="true" />
          دوّر على مدرسك أو مجموعتك
        </a>
        <button type="button" onClick={onClose} className="min-h-11 px-5 rounded-xl border border-[var(--glass-border)] text-sm font-bold cursor-pointer">تمام</button>
      </div>
    </section>
  );
}

export function ShowWelcomeAgain({ onShow }: { onShow: () => void }) {
  return (
    <button type="button" onClick={onShow} className="w-full min-h-11 text-xs font-bold text-[var(--accent)] hover:underline cursor-pointer">
      عرض الترحيب تاني
    </button>
  );
}
