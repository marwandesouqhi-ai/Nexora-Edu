import { lazy, Suspense, useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthPortal } from './hooks/useAuthPortal';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { AuthGateScreen } from './components/AuthGateScreen';
import { AmbientBg } from './components/ThemeSwitch';
import { useDarkMode } from './hooks/useDarkMode';
import { PRODUCT_NAME } from './lib/brand';
import { logSecurityEvent } from './lib/securityLog';

// Route-level code splitting: a student opening /portal no longer downloads the teacher dashboard (charts, QR scanner, exports).
const TeacherPortal = lazy(() => import('./components/TeacherPortal').then((m) => ({ default: m.TeacherPortal })));
const StudentPortal = lazy(() => import('./portal/StudentPortal').then((m) => ({ default: m.StudentPortal })));
const PrivacyPolicy = lazy(() => import('./portal/PrivacyPolicy').then((m) => ({ default: m.PrivacyPolicy })));
const ResetPasswordScreen = lazy(() =>
  import('./components/ResetPasswordScreen').then((m) => ({ default: m.ResetPasswordScreen }))
);
const ForcePasswordChangeScreen = lazy(() =>
  import('./components/ForcePasswordChangeScreen').then((m) => ({
    default: m.ForcePasswordChangeScreen,
  }))
);

function RouteFallback() {
  return <div className="min-h-dvh bg-[var(--bg-base)]" aria-busy="true" />;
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
    <div dir="rtl" className="min-h-screen flex items-center justify-center p-6 bg-[#F4F7F9] dark:bg-[#0D1318]">
      <div className="max-w-md w-full p-8 rounded-3xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] text-center space-y-4 shadow-xl">
        <img src="/icon-192.png" alt={PRODUCT_NAME} className="w-16 h-16 mx-auto rounded-2xl" />
        <div className="text-4xl font-black text-[#10B981]">404</div>
        <h1 className="font-black text-lg text-slate-900 dark:text-white">الصفحة غير موجودة</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          الرابط الذي فتحته غير متاح. يمكنك العودة إلى الصفحة الرئيسية.
        </p>
        <a
          href="/"
          className="min-h-11 inline-flex items-center justify-center px-6 py-2.5 rounded-2xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-bold"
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
    <div className="min-h-screen flex items-center justify-center p-6 bg-[#F4F7F9] dark:bg-[#0D1318]">
      <div className="max-w-md w-full p-7 rounded-3xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] text-center space-y-4">
        <h2 className="font-black text-lg">حساب المساعد غير مفعّل أو موقوف</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          يرجى التواصل مع المعلم لتفعيل صلاحيتك.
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

function SessionLoadingScreen() {
  return (
    <div dir="rtl" className="min-h-dvh w-full flex flex-col items-center justify-center p-6 bg-[var(--bg-base)] text-[var(--text-main)] relative overflow-hidden">
      <AmbientBg />
      <div className="relative z-10 flex flex-col items-center gap-4 text-center">
        <img
          src="/icon-192.png"
          alt={PRODUCT_NAME}
          className="w-18 h-18 rounded-[20px] shadow-xl ring-1 ring-white/15 object-cover"
        />
        <div className="font-bold text-lg text-[var(--text-main)]">{PRODUCT_NAME}</div>
        <div className="w-7 h-7 rounded-full border-3 border-[var(--glass-border)] border-t-[var(--accent)] animate-spin" />
        <p className="text-xs font-semibold text-[var(--text-muted)]">جارٍ تحميل حسابك...</p>
      </div>
    </div>
  );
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
    signInWithEmail,
    registerTeacher,
    logout,
  } = useAuthPortal();

  const [isDark, toggleDark] = useDarkMode();

  if (initializing) {
    return <SessionLoadingScreen />;
  }

  if (loading || !user || !profile) {
    return (
      <AuthGateScreen
        loading={loading}
        blockedReason={blockedReason}
        authError={authError}
        isDark={isDark}
        onToggleDark={toggleDark}
        onSignIn={signInWithEmail}
        onRegisterTeacher={registerTeacher}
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
      <Suspense fallback={<RouteFallback />}>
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

export function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';

  const content =
    path === '/privacy' ? (
      <Suspense fallback={<RouteFallback />}>
        <PrivacyPolicy />
      </Suspense>
    ) : path === '/portal' ? (
      <Suspense fallback={<RouteFallback />}>
        <StudentPortal />
      </Suspense>
    ) : path === '/reset' || path === '/reset/confirm' ? (
      <Suspense fallback={<RouteFallback />}>
        <ResetPasswordScreen mode={path === '/reset' ? 'request' : 'confirm'} />
      </Suspense>
    ) : path === '/' || path === '/signup' ? (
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
