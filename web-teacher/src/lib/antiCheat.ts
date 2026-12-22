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

/** Fisher–Yates; pass a seeded `rand` to make a student's order reproducible after a reload. */
export function shuffled<T>(items: readonly T[], rand: () => number = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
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
