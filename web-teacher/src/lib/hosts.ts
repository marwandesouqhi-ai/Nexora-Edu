/**
 * This is the teacher web app. It is served on:
 *  - teachers.nexoraedu.app   → teachers and assistants (CRM)
 * Students and parents have their own app (web-student) on nexoraedu.app, so links between the two apps are always
 * absolute. On localhost the two dev servers sit side by side (teacher 5173, student 5175).
 */
export const STUDENT_ORIGIN = 'https://nexoraedu.app';
export const TEACHER_ORIGIN = 'https://teachers.nexoraedu.app';
const LOCAL_STUDENT_ORIGIN = 'http://localhost:5175';

/** Old production address that now only forwards. Localhost and preview channels are untouched. */
const LEGACY_TEACHER_HOSTS = new Set(['nexora-edu-teachers.web.app']);

function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost');
}

function currentHost(): string {
  return typeof window === 'undefined' ? '' : window.location.hostname.toLowerCase();
}

/** Origin to use in links that students open: the student app, never this one. */
export function studentOrigin(): string {
  return isLocalHost(currentHost()) ? LOCAL_STUDENT_ORIGIN : STUDENT_ORIGIN;
}

/** Origin to use in links that teachers and assistants open: this very app. */
export function teacherOrigin(): string {
  if (typeof window === 'undefined') return TEACHER_ORIGIN;
  return isLocalHost(currentHost()) ? window.location.origin : TEACHER_ORIGIN;
}

/** True on the production teacher host (and the legacy forwarding address), false on localhost and previews. */
export function isTeacherHost(): boolean {
  const host = currentHost();
  return host === 'teachers.nexoraedu.app' || LEGACY_TEACHER_HOSTS.has(host);
}

/** Pages that only exist in the student app. Old links to them are forwarded there. */
export function isStudentPath(path: string): boolean {
  return (
    path === '/explore' ||
    path === '/portal' ||
    path === '/checkout' ||
    path === '/payment-status' ||
    path === '/payments-history' ||
    /^\/teacher\/[^/]+$/.test(path)
  );
}

/**
 * Where the current address must be forwarded to, or null when this app serves it.
 *  - the old *.web.app address forwards to the custom domain, keeping path, query and hash;
 *  - student-only pages opened on the teacher site go to the student site.
 */
export function crossHostRedirect(path: string): string | null {
  if (typeof window === 'undefined') return null;
  const tail = `${path === '/' ? '' : path}${window.location.search}${window.location.hash}`;
  if (LEGACY_TEACHER_HOSTS.has(currentHost())) {
    return `${isStudentPath(path) ? STUDENT_ORIGIN : TEACHER_ORIGIN}${tail}`;
  }
  if (isStudentPath(path)) return `${studentOrigin()}${tail}`;
  return null;
}
