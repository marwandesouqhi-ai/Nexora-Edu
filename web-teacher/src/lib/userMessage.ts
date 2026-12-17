/** Shows our own Arabic messages; hides raw Firebase/SDK text (English) behind the fallback. */
export function userMessage(err: unknown, fallback: string): string {
  const m = err instanceof Error ? err.message : '';
  return m && /[\u0600-\u06FF]/.test(m) && !/firebase|firestore|permission|auth\//i.test(m) ? m : fallback;
}
