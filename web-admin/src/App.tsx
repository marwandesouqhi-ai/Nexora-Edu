import { Suspense, lazy, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthPortal } from './hooks/useAuthPortal';
import { useDarkMode } from './hooks/useDarkMode';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { AuthGateScreen } from './components/AuthGateScreen';
import { AmbientBg } from './components/ThemeSwitch';
import { AdminBrandMark } from './admin/AdminBrandLogo';
import type { TeacherWorkspace } from './types/models';

const AdminShell = lazy(() => import('./admin/AdminShell').then((m) => ({ default: m.AdminShell })));
const TeacherPortal = lazy(() => import('./components/TeacherPortal').then((m) => ({ default: m.TeacherPortal })));
const ForcePasswordChangeScreen = lazy(() =>
  import('./components/ForcePasswordChangeScreen').then((m) => ({ default: m.ForcePasswordChangeScreen }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 2 * 60 * 1000,
      gcTime: 10 * 60 * 1000,
      refetchOnWindowFocus: false,
    },
  },
});

function SessionLoadingScreen() {
  return (
    <div dir="rtl" className="min-h-dvh w-full flex flex-col items-center justify-center p-6 bg-[var(--bg-base)] text-[var(--text-main)] relative overflow-hidden">
      <AmbientBg />
      <div className="relative z-10 flex flex-col items-center gap-4 text-center">
        <AdminBrandMark size={64} />
        <div className="font-bold text-lg text-[var(--text-main)]">NexoraEDU</div>
        <div className="w-7 h-7 rounded-full border-3 border-[var(--glass-border)] border-t-[var(--accent)] animate-spin" />
        <p className="text-xs font-semibold text-[var(--text-muted)]">جارٍ التحقق من الجلسة...</p>
      </div>
    </div>
  );
}

function AdminRoot() {
  const {
    initializing,
    loading,
    user,
    profile,
    isSuperAdmin,
    adminMember,
    blockedReason,
    authError,
    signInWithEmail,
    resetPassword,
    logout,
  } = useAuthPortal();
  const [isDark, toggleDark] = useDarkMode();
  const [inspectedWorkspace, setInspectedWorkspace] = useState<TeacherWorkspace | null>(null);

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
        onResetPassword={resetPassword}
        subtitle="لوحة إدارة المنصة"
        footer="مسموح فقط لحساب مالك المنصة وفريق الإدارة"
      />
    );
  }

  if (!isSuperAdmin && profile.mustChangePassword === true) {
    return (
      <ForcePasswordChangeScreen
        user={user}
        profile={profile}
        isDark={isDark}
        onToggleDark={toggleDark}
        onLogout={logout}
      />
    );
  }

  // Owner "inspect workspace" view: read the teacher's workspace from inside the admin app.
  if ((isSuperAdmin || adminMember?.permissions?.canInspectWorkspaces === true) && inspectedWorkspace?.ownerUid) {
    return (
      <TeacherPortal
        profile={profile}
        userEmail={user.email || ''}
        staffAccess={null}
        workspaceTeacherId={inspectedWorkspace.ownerUid}
        workspaceTeacherName={inspectedWorkspace.teacherName}
        workspaceSubject={inspectedWorkspace.subject}
        isOwnerInspecting
        onExitInspection={() => setInspectedWorkspace(null)}
        isDark={isDark}
        onToggleDark={toggleDark}
        onLogout={logout}
      />
    );
  }

  return (
    <AdminShell
      profile={profile}
      isSuperAdmin={isSuperAdmin}
      adminMember={adminMember}
      isDark={isDark}
      onToggleDark={toggleDark}
      onLogout={logout}
      onInspectWorkspace={setInspectedWorkspace}
    />
  );
}

export function AdminApp() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <Suspense fallback={<SessionLoadingScreen />}>
          <AdminRoot />
        </Suspense>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}

export default AdminApp;
