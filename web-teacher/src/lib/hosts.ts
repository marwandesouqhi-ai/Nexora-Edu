/**
 * Two public hosts share one build:
 *  - nexoraedu.app            → students (landing, teacher directory, portal, checkout)
 *  - teachers.nexoraedu.app   → teachers and assistants (CRM)
 * Any other host (the legacy *.web.app site, localhost, previews) behaves as before and serves everything.
 */
export const STUDENT_ORIGIN = 'https://nexoraedu.app';
export const TEACHER_ORIGIN = 'https://teachers.nexoraedu.app';

/** Old production addresses that now only forward. Localhost and preview channels are untouched. */
const LEGACY_STUDENT_HOSTS = new Set(['nexora-edu-app.web.app']);
const LEGACY_TEACHER_HOSTS = new Set(['nexora-edu-teachers.web.app']);

export type HostKind = 'student' | 'teacher' | 'legacy';

const STUDENT_HOSTS = new Set(['nexoraedu.app', 'www.nexoraedu.app']);
const TEACHER_HOSTS = new Set(['teachers.nexoraedu.app']);

export function hostKind(hostname?: string): HostKind {
  const h = (hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')).toLowerCase();
  if (STUDENT_HOSTS.has(h)) return 'student';
  if (TEACHER_HOSTS.has(h)) return 'teacher';
  return 'legacy';
}

/** Origin to use in links that students open. Legacy/local hosts keep using themselves. */
export function studentOrigin(): string {
  if (typeof window === 'undefined') return STUDENT_ORIGIN;
  return hostKind() === 'legacy' ? window.location.origin : STUDENT_ORIGIN;
}

/** Origin to use in links that teachers and assistants open. */
export function teacherOrigin(): string {
  if (typeof window === 'undefined') return TEACHER_ORIGIN;
  return hostKind() === 'legacy' ? window.location.origin : TEACHER_ORIGIN;
}

/** Paths that belong to the student side. */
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

/** Paths that belong to the teacher side (everything except the shared ones below). */
export function isTeacherPath(path: string, teacherRoutes: ReadonlySet<string>): boolean {
  if (path === '/') return false; // the root is decided per host
  return path === '/for-teachers' || teacherRoutes.has(path);
}

/**
 * Cross-host redirect target for the current location, or null when the page belongs to this host.
 * Shared pages (/privacy, /reset, /reset/confirm, /verify-email) are served by both hosts.
 */
export function crossHostRedirect(path: string, teacherRoutes: ReadonlySet<string>): string | null {
  if (typeof window === 'undefined') return null;
  const kind = hostKind();
  const tail = `${path === '/' ? '' : path}${window.location.search}${window.location.hash}`;
  // The old *.web.app addresses forward to the custom domains, keeping path, query and hash.
  const host = window.location.hostname.toLowerCase();
  if (LEGACY_STUDENT_HOSTS.has(host) || LEGACY_TEACHER_HOSTS.has(host)) {
    const teacherSide =
      LEGACY_TEACHER_HOSTS.has(host) ||
      isTeacherPath(path, teacherRoutes) ||
      path === '/reset' ||
      path === '/reset/confirm' ||
      path === '/verify-email';
    return `${teacherSide ? TEACHER_ORIGIN : STUDENT_ORIGIN}${tail}`;
  }
  if (kind === 'student' && isTeacherPath(path, teacherRoutes)) return `${TEACHER_ORIGIN}${tail}`;
  if (kind === 'teacher' && isStudentPath(path)) return `${STUDENT_ORIGIN}${tail}`;
  return null;
}
