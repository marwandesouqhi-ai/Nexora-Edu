/** Telling a passing failure from a real one, for the calls a visitor makes to the server. */

export const errorCode = (e: unknown) => String((e as { code?: string } | null)?.code ?? '').replace(/^functions\//, '') || 'unknown';

/** Failures that say nothing about what was sent: worth another try. */
const PASSING = new Set(['internal', 'unavailable', 'deadline-exceeded', 'unknown', 'cancelled', 'aborted']);
const WAIT_MS = [600, 1800];
const wait = (ms: number) => new Promise((done) => window.setTimeout(done, ms));

/** Runs `call` again after a passing failure. It is given the code of the failure before it, for the server's log. */
export async function withRetry<T>(call: (retryOf?: string) => Promise<T>): Promise<T> {
  let retryOf: string | undefined;
  for (let i = 0; ; i++) {
    try {
      return await call(retryOf);
    } catch (e) {
      retryOf = errorCode(e);
      console.warn('call failed:', retryOf);
      if (!PASSING.has(retryOf) || navigator.onLine === false || i >= WAIT_MS.length) throw e;
      await wait(WAIT_MS[i]);
    }
  }
}

/** The library reports a lost connection and a server fault alike, so the site itself is asked. */
async function isOffline(): Promise<boolean> {
  if (navigator.onLine === false) return true;
  try {
    await fetch(`/favicon.ico?t=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
    return false;
  } catch {
    return true;
  }
}

/** One Arabic line that says what happened and what to do. */
export async function callErrorMessage(e: unknown): Promise<string> {
  const code = errorCode(e);
  if (code === 'resource-exhausted') return 'محاولات كتير ورا بعض. استنى دقيقة وجرّب تاني.';
  const own = (e as { message?: string } | null)?.message ?? '';
  if (!PASSING.has(code) && /[\u0600-\u06FF]/.test(own)) return own;
  if (await isOffline()) return 'مفيش اتصال بالإنترنت. راجع الشبكة وجرّب تاني.';
  return 'السيرفر ما ردّش دلوقتي، والمشكلة مش من عندك. استنى دقيقة وجرّب تاني.';
}
