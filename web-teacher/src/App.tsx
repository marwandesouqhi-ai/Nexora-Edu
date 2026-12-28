import { lazy, Suspense, useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthPortal } from './hooks/useAuthPortal';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { BootSkeleton, type BootKind } from './components/BootSkeleton';
import { AuthGateScreen } from './components/AuthGateScreen';
import { VerifyEmailGate } from './components/VerifyEmailGate';
import { useDarkMode } from './hooks/useDarkMode';
import { ThemeSwitch } from './components/ThemeSwitch';
import { PRODUCT_NAME } from './lib/brand';
import { logSecurityEvent } from './lib/securityLog';
import { crossHostRedirect, isTeacherHost, TEACHER_ORIGIN } from './lib/hosts';

// Route-level code splitting: each page is its own chunk, so the login screen never downloads the whole dashboard (charts, QR scanner, exports).
const TeacherPortal = lazy(() => import('./components/TeacherPortal').then((m) => ({ default: m.TeacherPortal })));
const PrivacyPolicy = lazy(() => import('./portal/PrivacyPolicy').then((m) => ({ default: m.PrivacyPolicy })));
const ForTeachersPage = lazy(() =>
  import('./marketplace/ForTeachersPage').then((m) => ({ default: m.ForTeachersPage }))
);
const ResetPasswordScreen = lazy(() =>
  import('./components/ResetPasswordScreen').then((m) => ({ default: m.ResetPasswordScreen }))
);
const ForcePasswordChangeScreen = lazy(() =>
  import('./components/ForcePasswordChangeScreen').then((m) => ({
    default: m.ForcePasswordChangeScreen,
  }))
);

function RouteFallback({ kind = 'app' }: { kind?: BootKind }) {
  return <BootSkeleton kind={kind} />;
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 2 * 60 * 1000,
      gcTime: 10 * 60 * 1000,
      refetchOnWindowFocus: false,
    },
  },
});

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

function InactiveAssistantScreen({
  email,
  name,
  onLogout,
}: {
  email: string;
  name: string;
  onLogout: () => void;
}) {
  useEffect(() => {
    void logSecurityEvent({
      eventType: 'ROLE_PORTAL_MISMATCH',
      severity: 'MEDIUM',
      actorEmail: email || null,
      actorName: name,
      actorRole: 'ASSISTANT',
      targetResource: 'staff_access',
      action: 'محاولة دخول مساعد موقوف أو غير مفعّل',
      details: `حساب مساعد موقوف أو بلا صلاحية فعالة حاول الدخول (${email || name})`,
    });
  }, [email, name]);

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg-base)]">
      <div className="max-w-md w-full p-7 rounded-3xl glass-card text-center space-y-4">
        <h2 className="font-black text-lg">حساب المساعد غير مفعّل أو موقوف</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          يرجى التواصل مع المدرس لتفعيل صلاحيتك.
        </p>
        <button
          onClick={onLogout}
          className="px-5 py-2.5 rounded-xl bg-red-600 text-white text-xs font-bold"
        >
          تسجيل الخروج
        </button>
      </div>
    </div>
  );
}

const RETURNING_KEY = 'nexora_returning_teacher';

function isReturningTeacher(): boolean {
  try {
    return localStorage.getItem(RETURNING_KEY) === '1';
  } catch {
    return false;
  }
}

/** True only for the bare root link, for visitors who never signed in on this device and did not ask for login. */
function showLandingFirst(): boolean {
  if (window.location.pathname.replace(/\/+$/, '') !== '') return false;
  const params = new URLSearchParams(window.location.search);
  return !params.has('login') && !isReturningTeacher();
}

function PortalRoot() {
  const {
    initializing,
    loading,
    user,
    profile,
    staffAccess,
    blockedReason,
    authError,
    verifyGate,
    googleSetup,
    signInGoogle,
    finishGoogleSetup,
    signInWithEmail,
    registerTeacher,
    checkVerification,
    cancelVerification,
    logout,
  } = useAuthPortal();

  const [isDark, toggleDark] = useDarkMode();

  useEffect(() => {
    if (!user) return;
    try {
      localStorage.setItem(RETURNING_KEY, '1');
    } catch {
      // ignore storage restrictions
    }
  }, [user]);

  if (initializing) {
    // Nobody signed in on this device before: the services page does not wait for the session check.
    if (showLandingFirst()) {
      return (
        <Suspense fallback={<RouteFallback kind="hero" />}>
          <ForTeachersPage />
        </Suspense>
      );
    }
    return <BootSkeleton kind={isReturningTeacher() ? 'app' : 'form'} label="جارٍ تحميل حسابك..." />;
  }

  // A teacher who signed up must confirm the email address before the workspace is created.
  if (verifyGate) {
    return (
      <VerifyEmailGate
        email={verifyGate.email}
        justSent={verifyGate.justSent}
        error={authError}
        isDark={isDark}
        onToggleDark={toggleDark}
        onCheck={checkVerification}
        onBack={cancelVerification}
      />
    );
  }

  // A new Google account: the details of the workspace, without any email.
  if (googleSetup) {
    return (
      <AuthGateScreen
        // its own form: the sign-in screen that was open must not hand over its empty fields
        key="google-setup"
        loading={loading}
        blockedReason={null}
        authError={authError}
        isDark={isDark}
        onToggleDark={toggleDark}
        onSignIn={signInWithEmail}
        googleSetup={{ ...googleSetup, onFinish: finishGoogleSetup, onCancel: cancelVerification }}
      />
    );
  }

  if (loading || !user || !profile) {
    // First-time visitors opening the root link see the services page; returning teachers go straight to login.
    if (showLandingFirst()) {
      return (
        <Suspense fallback={<RouteFallback kind="hero" />}>
          <ForTeachersPage />
        </Suspense>
      );
    }
    return (
      <AuthGateScreen
        loading={loading}
        blockedReason={blockedReason}
        authError={authError}
        isDark={isDark}
        onToggleDark={toggleDark}
        onSignIn={signInWithEmail}
        onRegisterTeacher={registerTeacher}
        onGoogle={signInGoogle}
      />
    );
  }

  // Assistant waiting for activation
  if (profile.accountMode === 'ASSISTANT' && (!staffAccess || !staffAccess.active)) {
    return (
      <InactiveAssistantScreen
        email={user.email || ''}
        name={profile.displayName}
        onLogout={logout}
      />
    );
  }

  if (profile.mustChangePassword === true) {
    return (
      <Suspense fallback={<RouteFallback kind="form" />}>
        <ForcePasswordChangeScreen
          user={user}
          profile={profile}
          isDark={isDark}
          onToggleDark={toggleDark}
          onLogout={logout}
        />
      </Suspense>
    );
  }

  const workspaceTeacherId =
    profile.accountMode === 'ASSISTANT' ? staffAccess!.teacherId : profile.userId;

  const workspaceTeacherName =
    profile.accountMode === 'ASSISTANT' ? staffAccess!.teacherName : profile.displayName;

  const workspaceSubject = profile.subject;

  return (
    <TeacherPortal
      profile={profile}
      userEmail={user.email || ''}
      staffAccess={staffAccess}
      workspaceTeacherId={workspaceTeacherId}
      workspaceTeacherName={workspaceTeacherName}
      workspaceSubject={workspaceSubject}
      isOwnerInspecting={false}
      isDark={isDark}
      onToggleDark={toggleDark}
      onLogout={logout}
    />
  );
}

/** MUST list every address in PATH_TO_TAB (TeacherPortal.tsx): anything else opens as "page not found". */
const TEACHER_ROUTES = new Set([
  '/',
  '/signup',
  '/dashboard',
  '/students',
  '/attendance',
  '/subscriptions',
  '/activity',
  '/assistants',
  '/announcements',
  '/marketplace',
  '/lessons',
  '/online-classes',
  '/academics',
  '/exams',
  '/money',
  '/money/earnings',
  '/money/online-payments',
  '/money/payment-methods',
  '/money/platform-bill',
  '/payment-review',
  '/wallet',
  '/finance',
  '/expenses',
  '/myplan',
  '/support',
  '/settings',
  '/messages',
]);

export function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';

  // Student pages (and the old *.web.app address) are forwarded to the right host.
  const redirectTarget = crossHostRedirect(path);
  useEffect(() => {
    if (redirectTarget) window.location.replace(redirectTarget);
  }, [redirectTarget]);

  // On the teachers host every page names that host as its own address.
  useEffect(() => {
    if (!isTeacherHost()) return;
    const link = document.querySelector('link[rel="canonical"]');
    if (link) link.setAttribute('href', `${TEACHER_ORIGIN}${path === '/' ? '/' : path}`);
  }, [path]);

  const content = redirectTarget ? (
    <RouteFallback />
  ) : path === '/privacy' ? (
      <Suspense fallback={<RouteFallback kind="content" />}>
        <PrivacyPolicy />
      </Suspense>
    ) : path === '/for-teachers' ? (
      <Suspense fallback={<RouteFallback kind="hero" />}>
        <ForTeachersPage />
      </Suspense>
    ) : path === '/reset' || path === '/reset-password' ? (
      <Suspense fallback={<RouteFallback kind="form" />}>
        <ResetPasswordScreen />
      </Suspense>
    ) : TEACHER_ROUTES.has(path) ? (
      <QueryClientProvider client={queryClient}>
        <Suspense fallback={<RouteFallback />}>
          <PortalRoot />
        </Suspense>
      </QueryClientProvider>
    ) : (
      <NotFoundScreen path={path} />
    );

  return <AppErrorBoundary>{content}</AppErrorBoundary>;
}

export default App;
