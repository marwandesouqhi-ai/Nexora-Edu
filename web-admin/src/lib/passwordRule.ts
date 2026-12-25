/** The same rule as the password policy in Firebase Authentication. It applies to new passwords only, never to sign-in. */
export const PASSWORD_HINT = '8 أحرف على الأقل، فيها حرف كبير وحرف صغير ورقم';
export const WEAK_PASSWORD = `كلمة المرور لازم تكون ${PASSWORD_HINT} (بالإنجليزي).`;

export const isStrongPassword = (p: string): boolean => p.length >= 8 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /[0-9]/.test(p);

/** Firebase answers with either code, depending on which part of the rule was missed. */
export const isWeakPasswordCode = (code?: string): boolean => code === 'auth/weak-password' || code === 'auth/password-does-not-meet-requirements';
