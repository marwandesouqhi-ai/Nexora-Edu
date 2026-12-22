/**
 * This is the student web app. It is served on:
 *  - nexoraedu.app   → students and parents (landing, teacher directory, portal, checkout)
 * Teachers and assistants have their own app (web-teacher) on teachers.nexoraedu.app, so links between the two apps
 * are always absolute. On localhost the two dev servers sit side by side (student 5175, teacher 5173).
 */
export const STUDENT_ORIGIN = 'https://nexoraedu.app';
export const TEACHER_ORIGIN = 'https://teachers.nexoraedu.app';
const LOCAL_TEACHER_ORIGIN = 'http://localhost:5173';

/** Old production address that now only forwards. Localhost and preview channels are untouched. */
const LEGACY_STUDENT_HOSTS = new Set(['nexora-edu-app.web.app']);

function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost');
}

function currentHost(): string {
  return typeof window === 'undefined' ? '' : window.location.hostname.toLowerCase();
}

/** Origin of the teacher app, for the few links that lead teachers out of this app. */
export function teacherOrigin(): string {
  return isLocalHost(currentHost()) ? LOCAL_TEACHER_ORIGIN : TEACHER_ORIGIN;
}

/** Pages that only exist in the teacher app. Old links to them are forwarded there. */
const TEACHER_PATHS = new Set([
  '/for-teachers',
  '/signup',
  '/dashboard',
  '/students',
  '/attendance',
  '/subscriptions',
  '/assistants',
  '/announcements',
  '/marketplace',
  '/lessons',
  '/online-classes',
  '/academics',
  '/exams',
  '/finance',
  '/expenses',
  '/myplan',
  '/support',
  '/settings',
  '/messages',
]);

/**
 * Where the current address must be forwarded to, or null when this app serves it.
 *  - the old *.web.app address forwards to the custom domain, keeping path, query and hash;
 *  - teacher-only pages opened on the student site go to the teacher site.
 */
export function crossHostRedirect(path: string): string | null {
  if (typeof window === 'undefined') return null;
  const tail = `${path === '/' ? '' : path}${window.location.search}${window.location.hash}`;
  const teacherSide = TEACHER_PATHS.has(path);
  if (LEGACY_STUDENT_HOSTS.has(currentHost())) return `${teacherSide ? TEACHER_ORIGIN : STUDENT_ORIGIN}${tail}`;
  if (teacherSide) return `${teacherOrigin()}${tail}`;
  return null;
}
