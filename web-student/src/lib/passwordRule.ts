/** The same rule as the password policy in Firebase Authentication. It applies to new passwords only, never to sign-in. */
export const PASSWORD_HINT = '8 أحرف على الأقل، فيها حرف كبير وحرف صغير ورقم';
export const WEAK_PASSWORD = `كلمة المرور لازم تكون ${PASSWORD_HINT} (بالإنجليزي).`;

/** The rule in parts, for the list that is ticked while the person types. */
export const PASSWORD_RULES: { label: string; ok: (p: string) => boolean }[] = [
  { label: '8 أحرف أو أكتر', ok: (p) => p.length >= 8 },
  { label: 'حرف كبير (A-Z)', ok: (p) => /[A-Z]/.test(p) },
  { label: 'حرف صغير (a-z)', ok: (p) => /[a-z]/.test(p) },
  { label: 'رقم (0-9)', ok: (p) => /[0-9]/.test(p) },
];
export const isStrongPassword = (p: string): boolean => PASSWORD_RULES.every((r) => r.ok(p));

/** Firebase answers with either code, depending on which part of the rule was missed. */
export const isWeakPasswordCode = (code?: string): boolean => code === 'auth/weak-password' || code === 'auth/password-does-not-meet-requirements';
