/**
 * Client-side exam protection. Deterrence only: a browser cannot truly block screenshots or a second device,
 * so every violation is logged (see `onViolation`) and the server must be the source of truth for time and results.
 */

export type ViolationType =
  | 'tab_hidden'
  | 'window_blur'
  | 'fullscreen_exit'
  | 'copy_cut_paste'
  | 'context_menu'
  | 'blocked_shortcut'
  | 'print_screen';

export interface ViolationEvent {
  type: ViolationType;
  /** Client wall-clock; the server stamps its own time when the log is stored. */
  at: number;
}

export interface ExamGuardOptions {
  /** Violations that count towards `maxViolations` (shortcuts/copy are logged but only warn). */
  maxViolations: number;
  onViolation: (e: ViolationEvent, count: number) => void;
  /** Called once when the count passes the limit; the caller auto-submits and flags the attempt. */
  onLimitExceeded: (count: number) => void;
  /** Called when focus is lost / regained so the UI can blur the questions. */
  onObscure: (obscured: boolean) => void;
  requireFullscreen?: boolean;
}

const COUNTED: ViolationType[] = ['tab_hidden', 'window_blur', 'fullscreen_exit'];

const isBlockedCombo = (e: KeyboardEvent): boolean => {
  const k = e.key.toLowerCase();
  const mod = e.ctrlKey || e.metaKey;
  if (k === 'f12') return true;
  if (mod && ['c', 'x', 'v', 'a', 'p', 's', 'u'].includes(k)) return true;
  if (mod && e.shiftKey && ['i', 'j', 'c'].includes(k)) return true;
  return false;
};

/** Installs every listener and returns a disposer. Safe to call once per exam attempt. */
export function installExamGuard(opts: ExamGuardOptions): () => void {
  let count = 0;
  let exceeded = false;
  let lastCounted = 0;

  const report = (type: ViolationType) => {
    const now = Date.now();
    // blur + visibilitychange fire together for one tab switch: count the pair once.
    if (COUNTED.includes(type)) {
      if (now - lastCounted < 800) return;
      lastCounted = now;
      count += 1;
    }
    opts.onViolation({ type, at: now }, count);
    if (!exceeded && count >= opts.maxViolations) {
      exceeded = true;
      opts.onLimitExceeded(count);
    }
  };

  const stop = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const onVisibility = () => {
    if (document.hidden) {
      opts.onObscure(true);
      report('tab_hidden');
    } else if (document.hasFocus()) {
      opts.onObscure(false);
    }
  };
  const onBlur = () => {
    opts.onObscure(true);
    report('window_blur');
  };
  const onFocus = () => {
    if (!document.hidden) opts.onObscure(false);
  };
  const onFullscreen = () => {
    if (opts.requireFullscreen && !document.fullscreenElement) {
      opts.onObscure(true);
      report('fullscreen_exit');
    }
  };
  const onClipboard = (e: Event) => {
    stop(e);
    report('copy_cut_paste');
  };
  const onContext = (e: Event) => {
    stop(e);
    report('context_menu');
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'PrintScreen') {
      void navigator.clipboard?.writeText('').catch(() => undefined);
      report('print_screen');
      return;
    }
    if (isBlockedCombo(e)) {
      stop(e);
      report('blocked_shortcut');
    }
  };

  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);
  document.addEventListener('fullscreenchange', onFullscreen);
  for (const ev of ['copy', 'cut', 'paste', 'dragstart']) document.addEventListener(ev, onClipboard, true);
  document.addEventListener('contextmenu', onContext, true);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('keyup', onKey, true);

  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('fullscreenchange', onFullscreen);
    for (const ev of ['copy', 'cut', 'paste', 'dragstart']) document.removeEventListener(ev, onClipboard, true);
    document.removeEventListener('contextmenu', onContext, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('keyup', onKey, true);
  };
}

export async function enterExamFullscreen(): Promise<boolean> {
  try {
    await document.documentElement.requestFullscreen?.();
    return Boolean(document.fullscreenElement);
  } catch {
    return false; // iOS Safari / some PWAs: fullscreen unsupported, rely on the other signals.
  }
}

/** Fisher–Yates; pass a seeded `rand` to make a student's order reproducible after a reload. */
export function shuffled<T>(items: readonly T[], rand: () => number = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Small deterministic PRNG (mulberry32) seeded from a string such as `${examId}:${studentId}`. */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Summarises a violation log for the teacher view. */
export const VIOLATION_LABEL: Record<ViolationType, string> = {
  tab_hidden: 'خرج من التاب',
  window_blur: 'فقد التركيز على النافذة',
  fullscreen_exit: 'خرج من ملء الشاشة',
  copy_cut_paste: 'حاول النسخ/اللصق',
  context_menu: 'القائمة اليمنى',
  blocked_shortcut: 'اختصار ممنوع',
  print_screen: 'PrintScreen',
};

export function summariseViolations(log: { type: ViolationType }[]): { type: ViolationType; n: number }[] {
  const m = new Map<ViolationType, number>();
  log.forEach((v) => m.set(v.type, (m.get(v.type) ?? 0) + 1));
  return Array.from(m, ([type, n]) => ({ type, n }));
}
