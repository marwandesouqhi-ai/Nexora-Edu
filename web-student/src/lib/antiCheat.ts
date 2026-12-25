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
  /** Violations the server already counted for this attempt, so a page reload does not start again from zero. */
  initialCount?: number;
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

export interface ExamGuard {
  dispose: () => void;
  /** Raises the count to the server's when the server knows more (another tab, or a reload while a log was on its way). */
  sync: (serverCount: number) => void;
}

/** Installs every listener. Safe to call once per exam attempt. */
export function installExamGuard(opts: ExamGuardOptions): ExamGuard {
  let count = Math.max(0, opts.initialCount ?? 0);
  let exceeded = false;
  let lastCounted = 0;

  let disposed = false;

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
  // Clicking inside the exam paper (an iframe) blurs this window while the student is still on the exam page:
  // `document.hasFocus()` stays true then. No event tells when they leave from inside the paper, so it is watched.
  let paperWatch: ReturnType<typeof setInterval> | undefined;
  const stopPaperWatch = () => {
    clearInterval(paperWatch);
    paperWatch = undefined;
  };
  const left = () => {
    opts.onObscure(true);
    report('window_blur');
  };
  const onBlur = () => {
    // the focus reaches the iframe just after this event
    setTimeout(() => {
      if (disposed || document.hidden) return; // a hidden tab is reported by `visibilitychange`
      if (!document.hasFocus()) return left();
      if (paperWatch || document.activeElement?.tagName !== 'IFRAME') return;
      let inside = true;
      paperWatch = setInterval(() => {
        if (document.hidden) return;
        const now = document.hasFocus();
        if (inside && !now) left();
        else if (!inside && now) opts.onObscure(false);
        inside = now;
      }, 400);
    }, 0);
  };
  const onFocus = () => {
    stopPaperWatch();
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

  const dispose = () => {
    disposed = true;
    stopPaperWatch();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('fullscreenchange', onFullscreen);
    for (const ev of ['copy', 'cut', 'paste', 'dragstart']) document.removeEventListener(ev, onClipboard, true);
    document.removeEventListener('contextmenu', onContext, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('keyup', onKey, true);
  };
  return {
    dispose,
    sync: (serverCount) => {
      count = Math.max(count, serverCount);
    },
  };
}

export async function enterExamFullscreen(): Promise<boolean> {
  try {
    // some in-app browsers never answer the request: the exam must start anyway
    await Promise.race([document.documentElement.requestFullscreen?.(), new Promise((r) => setTimeout(r, 3000))]);
    return Boolean(document.fullscreenElement);
  } catch {
    return false; // iOS Safari / some PWAs: fullscreen unsupported, rely on the other signals.
  }
}
