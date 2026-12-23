import { lazy, Suspense, useEffect } from 'react';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { BootSkeleton, type BootKind } from './components/BootSkeleton';
import { ThemeSwitch } from './components/ThemeSwitch';
import { useDarkMode } from './hooks/useDarkMode';
import { PRODUCT_NAME } from './lib/brand';
import { crossHostRedirect } from './lib/hosts';
import { logSecurityEvent } from './lib/securityLog';

// Route-level code splitting: each page is its own chunk, so opening one never downloads the others.
const StudentPortal = lazy(() => import('./portal/StudentPortal').then((m) => ({ default: m.StudentPortal })));
const InviteOnboarding = lazy(() => import('./portal/InviteOnboarding').then((m) => ({ default: m.InviteOnboarding })));
const AccountDashboard = lazy(() => import('./portal/AccountDashboard').then((m) => ({ default: m.AccountDashboard })));
const CheckoutPage = lazy(() => import('./portal/CheckoutPage').then((m) => ({ default: m.CheckoutPage })));
const PaymentStatusPage = lazy(() =>
  import('./portal/PaymentStatusPage').then((m) => ({ default: m.PaymentStatusPage }))
);
const PaymentsHistoryPage = lazy(() =>
  import('./portal/PaymentsHistoryPage').then((m) => ({ default: m.PaymentsHistoryPage }))
);
const PrivacyPolicy = lazy(() => import('./portal/PrivacyPolicy').then((m) => ({ default: m.PrivacyPolicy })));
const PublicInfoPage = lazy(() => import('./portal/PublicInfoPages').then((m) => ({ default: m.PublicInfoPage })));
const ExplorePage = lazy(() => import('./marketplace/ExplorePage').then((m) => ({ default: m.ExplorePage })));
const TeacherPublicPage = lazy(() =>
  import('./marketplace/TeacherPublicPage').then((m) => ({ default: m.TeacherPublicPage }))
);
const StudentLandingPage = lazy(() =>
  import('./marketplace/StudentLandingPage').then((m) => ({ default: m.StudentLandingPage }))
);
const ResetPasswordScreen = lazy(() =>
  import('./components/ResetPasswordScreen').then((m) => ({ default: m.ResetPasswordScreen }))
);
const VerifyEmailScreen = lazy(() =>
  import('./components/VerifyEmailScreen').then((m) => ({ default: m.VerifyEmailScreen }))
);

function RouteFallback({ kind = 'content' }: { kind?: BootKind }) {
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
    <div dir="rtl" className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg-base)] text-[var(--text-main)] relative">
      <div className="fixed top-4 end-4 z-20">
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
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const teacherMatch = path.match(/^\/teacher\/([^/]+)$/);
  const isTeacherPage = Boolean(teacherMatch);

  // Teacher-only pages (and the old *.web.app address) are forwarded to the right host.
  // Invitations sent before the onboarding page existed open it too.
  const oldInvite = path === '/portal' ? new URLSearchParams(window.location.search).get('invite') : null;
  const redirectTarget = crossHostRedirect(path) ?? (oldInvite ? `/invite?token=${encodeURIComponent(oldInvite)}` : null);
  useEffect(() => {
    if (redirectTarget) window.location.replace(redirectTarget);
  }, [redirectTarget]);

  // The landing page and the privacy page keep the default title; every app page names itself.
  useEffect(() => {
    const appPage =
      path === '/explore' ||
      path === '/portal' ||
      path === '/account' ||
      path === '/invite' ||
      path === '/checkout' ||
      path === '/payment-status' ||
      path === '/payments-history' ||
      isTeacherPage;
    if (!appPage) return;
    document.title = path === '/explore' ? 'NexoraEDU للطلاب | دليل المدرسين' : 'NexoraEDU للطلاب | بوابة الطالب';
  }, [path, isTeacherPage]);

  const content = redirectTarget ? (
    <RouteFallback />
  ) : path === '/' ? (
    <Suspense fallback={<RouteFallback kind="hero" />}>
      <StudentLandingPage />
    </Suspense>
  ) : path === '/privacy' ? (
    <Suspense fallback={<RouteFallback />}>
      <PrivacyPolicy />
    </Suspense>
  ) : path === '/pricing' || path === '/terms' || path === '/refund' || path === '/contact' ? (
    <Suspense fallback={<RouteFallback />}>
      <PublicInfoPage path={path} />
    </Suspense>
  ) : path === '/explore' ? (
    <Suspense fallback={<RouteFallback />}>
      <ExplorePage />
    </Suspense>
  ) : teacherMatch ? (
    <Suspense fallback={<RouteFallback />}>
      <TeacherPublicPage teacherId={decodeURIComponent(teacherMatch[1])} />
    </Suspense>
  ) : path === '/portal' ? (
    <Suspense fallback={<RouteFallback />}>
      <StudentPortal />
    </Suspense>
  ) : path === '/account' ? (
    <Suspense fallback={<RouteFallback />}>
      <AccountDashboard />
    </Suspense>
  ) : path === '/invite' ? (
    <Suspense fallback={<RouteFallback kind="form" />}>
      <InviteOnboarding />
    </Suspense>
  ) : path === '/checkout' ? (
    <Suspense fallback={<RouteFallback />}>
      <CheckoutPage />
    </Suspense>
  ) : path === '/payment-status' ? (
    <Suspense fallback={<RouteFallback />}>
      <PaymentStatusPage />
    </Suspense>
  ) : path === '/payments-history' ? (
    <Suspense fallback={<RouteFallback />}>
      <PaymentsHistoryPage />
    </Suspense>
  ) : path === '/verify-email' ? (
    <Suspense fallback={<RouteFallback kind="form" />}>
      <VerifyEmailScreen />
    </Suspense>
  ) : path === '/reset' || path === '/reset/confirm' || path === '/reset-password' ? (
    <Suspense fallback={<RouteFallback kind="form" />}>
      <ResetPasswordScreen
        mode={
          path === '/reset/confirm' ||
          (path === '/reset-password' &&
            Boolean(new URLSearchParams(window.location.search).get('oobCode') || new URLSearchParams(window.location.search).get('token')))
            ? 'confirm'
            : 'request'
        }
      />
    </Suspense>
  ) : (
    <NotFoundScreen path={path} />
  );

  return <AppErrorBoundary>{content}</AppErrorBoundary>;
}

export default App;
