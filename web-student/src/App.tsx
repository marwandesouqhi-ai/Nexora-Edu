import { lazy, Suspense, useEffect, useLayoutEffect } from 'react';
import { classOfPath } from '../seo/arabic-catalog.mjs';
import { pageMeta, subjectsMeta } from '../seo/page-meta.mjs';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { BootSkeleton, type BootKind } from './components/BootSkeleton';
import { ThemeSwitch } from './components/ThemeSwitch';
import { useDarkMode } from './hooks/useDarkMode';
import { PRODUCT_NAME } from './lib/brand';
import { crossHostRedirect } from './lib/hosts';
import { isSubjectsGuide, useNavigation } from './lib/navigation';
import { logSecurityEvent } from './lib/securityLog';
import type { PublicInfoPath } from './portal/PublicInfoPages';

// Route-level code splitting: each page is its own chunk, so opening one never downloads the others.
const load = {
  landing: () => import('./marketplace/StudentLandingPage').then((m) => ({ default: m.StudentLandingPage })),
  explore: () => import('./marketplace/ExplorePage').then((m) => ({ default: m.ExplorePage })),
  subjects: () => import('./marketplace/SubjectsPage').then((m) => ({ default: m.SubjectsPage })),
  teacher: () => import('./marketplace/TeacherPublicPage').then((m) => ({ default: m.TeacherPublicPage })),
  info: () => import('./portal/PublicInfoPages').then((m) => ({ default: m.PublicInfoPage })),
  privacy: () => import('./portal/PrivacyPolicy').then((m) => ({ default: m.PrivacyPolicy })),
  portal: () => import('./portal/StudentPortal').then((m) => ({ default: m.StudentPortal })),
};
const StudentLandingPage = lazy(load.landing);
const ExplorePage = lazy(load.explore);
const SubjectsPage = lazy(load.subjects);
const TeacherPublicPage = lazy(load.teacher);
const PublicInfoPage = lazy(load.info);
const PrivacyPolicy = lazy(load.privacy);
const StudentPortal = lazy(load.portal);
const InviteOnboarding = lazy(() => import('./portal/InviteOnboarding').then((m) => ({ default: m.InviteOnboarding })));
const AccountDashboard = lazy(() => import('./portal/AccountDashboard').then((m) => ({ default: m.AccountDashboard })));
const CheckoutPage = lazy(() => import('./portal/CheckoutPage').then((m) => ({ default: m.CheckoutPage })));
const PaymentStatusPage = lazy(() =>
  import('./portal/PaymentStatusPage').then((m) => ({ default: m.PaymentStatusPage }))
);
const PaymentsHistoryPage = lazy(() =>
  import('./portal/PaymentsHistoryPage').then((m) => ({ default: m.PaymentsHistoryPage }))
);
const ResetPasswordScreen = lazy(() =>
  import('./components/ResetPasswordScreen').then((m) => ({ default: m.ResetPasswordScreen }))
);
const AuthActionPage = lazy(() =>
  import('./components/AuthActionPage').then((m) => ({ default: m.AuthActionPage }))
);

const isInfoPath = (path: string): path is PublicInfoPath =>
  path === '/pricing' || path === '/terms' || path === '/refund' || path === '/contact';

/** Fetches a page's code when the pointer or the keyboard reaches a link to it. A failure is left for the click to report. */
function prefetch(path: string) {
  const page =
    path === '/' ? load.landing
    : path === '/explore' ? load.explore
    : isSubjectsGuide(path) ? load.subjects
    : path === '/privacy' ? load.privacy
    : path === '/portal' ? load.portal
    : isInfoPath(path) ? load.info
    : load.teacher;
  page().catch(() => undefined);
}

const ORIGIN = 'https://nexoraedu.app';
const DEFAULT_TITLE = document.title;

/** Title, description and address of the page for the browser tab and search engines. */
function describePage(path: string) {
  const meta = isSubjectsGuide(path) ? subjectsMeta(classOfPath(path)) : pageMeta[path];
  // pages with a name of their own (a teacher, a receipt) set the title themselves
  document.title = meta?.title ?? (path === '/account' ? `حسابي | ${PRODUCT_NAME}` : path === '/invite' ? `دعوة طالب | ${PRODUCT_NAME}` : DEFAULT_TITLE);
  document.querySelector('meta[name="description"]')?.setAttribute('content', (meta ?? pageMeta['/']).description);
  document.querySelector('link[rel="canonical"]')?.setAttribute('href', ORIGIN + path + (isSubjectsGuide(path) ? '/' : ''));
}

/** The subject guide arrives with its text in the page (seo/site.mjs): it stays on screen until the page's code is here. */
const guideHtml = document.querySelector('#root > [data-guide]')?.outerHTML;

function RouteFallback({ kind = 'content' }: { kind?: BootKind }) {
  if (guideHtml && isSubjectsGuide(window.location.pathname.replace(/\/+$/, ''))) return <div dangerouslySetInnerHTML={{ __html: guideHtml }} />;
  return <BootSkeleton kind={kind} />;
}

const SUSPICIOUS_PATH_PARTS = ['/admin', '/superadmin', '/owner', '/wp-admin', '/api/', '/.env', '/debug', '/config'];

function NotFoundScreen({ path }: { path: string }) {
  const [isDark, toggleDark] = useDarkMode();

  useEffect(() => {
    const lower = path.toLowerCase();
    if (SUSPICIOUS_PATH_PARTS.some((part) => lower.includes(part))) {
      void logSecurityEvent({
        eventType: 'SUSPICIOUS_ROUTE',
        severity: 'HIGH',
        targetResource: path,
        action: 'محاولة الوصول لمسار محظور أو غير موجود',
        details: `مسار مشبوه: ${path}`,
        path,
      });
    }
  }, [path]);

  return (
    <div dir="rtl" className="min-h-screen flex items-center justify-center p-6 pt-20 md:pt-6 bg-[var(--bg-base)] text-[var(--text-main)] relative">
      <div className="absolute top-4 end-4 z-20">
        <ThemeSwitch isDark={isDark} onToggle={toggleDark} compact />
      </div>
      <div className="max-w-md w-full p-8 rounded-3xl glass-card text-center space-y-4 shadow-xl">
        <img src="/icon-192.png" alt={PRODUCT_NAME} className="w-16 h-16 mx-auto rounded-2xl" />
        <div className="text-4xl font-black text-[var(--accent)]">404</div>
        <h1 className="font-black text-lg text-slate-900 dark:text-white">الصفحة غير موجودة</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          الرابط الذي فتحته غير متاح. يمكنك العودة إلى الصفحة الرئيسية.
        </p>
        <a
          href="/"
          className="min-h-11 inline-flex items-center justify-center px-6 py-2.5 rounded-2xl accent-btn text-xs font-bold"
        >
          العودة إلى الصفحة الرئيسية
        </a>
      </div>
    </div>
  );
}

export function App() {
  const { path, key } = useNavigation(prefetch);
  const teacherMatch = path.match(/^\/teacher\/([^/]+)$/);

  // Teacher-only pages (and the old *.web.app address) are forwarded to the right host.
  // Invitations sent before the onboarding page existed open it too.
  const oldInvite = path === '/portal' ? new URLSearchParams(window.location.search).get('invite') : null;
  const redirectTarget = crossHostRedirect(path) ?? (oldInvite ? `/invite?token=${encodeURIComponent(oldInvite)}` : null);
  useEffect(() => {
    if (redirectTarget) window.location.replace(redirectTarget);
  }, [redirectTarget]);

  // before the page's own effects, so a page may still name itself
  useLayoutEffect(() => describePage(path), [path]);

  const kind: BootKind = path === '/' ? 'hero' : path === '/invite' || path === '/verify-email' || path === '/auth/action' || path.startsWith('/reset') ? 'form' : 'content';
  const query = new URLSearchParams(window.location.search);
  const content = redirectTarget ? (
    <RouteFallback />
  ) : path === '/' ? (
    <StudentLandingPage />
  ) : path === '/privacy' ? (
    <PrivacyPolicy />
  ) : isInfoPath(path) ? (
    <PublicInfoPage path={path} />
  ) : path === '/explore' ? (
    <ExplorePage />
  ) : isSubjectsGuide(path) ? (
    <SubjectsPage />
  ) : teacherMatch ? (
    <TeacherPublicPage teacherId={decodeURIComponent(teacherMatch[1])} />
  ) : path === '/portal' ? (
    <StudentPortal />
  ) : path === '/account' ? (
    <AccountDashboard />
  ) : path === '/invite' ? (
    <InviteOnboarding />
  ) : path === '/checkout' ? (
    <CheckoutPage />
  ) : path === '/payment-status' ? (
    <PaymentStatusPage />
  ) : path === '/payments-history' ? (
    <PaymentsHistoryPage />
  ) : path === '/auth/action' ? (
    <AuthActionPage />
  ) : path === '/verify-email' ? ( // links of emails sent before the page above existed
    <AuthActionPage fallbackMode="verifyEmail" />
  ) : path === '/reset/confirm' || (path === '/reset-password' && query.has('oobCode')) ? (
    <AuthActionPage fallbackMode="resetPassword" />
  ) : path === '/reset' || path === '/reset-password' ? (
    <ResetPasswordScreen />
  ) : (
    <NotFoundScreen path={path} />
  );

  return (
    <Suspense fallback={<RouteFallback kind={kind} />}>
      <AppErrorBoundary key={key}>{content}</AppErrorBoundary>
    </Suspense>
  );
}

export default App;
