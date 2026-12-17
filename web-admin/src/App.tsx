import { Suspense, lazy, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthPortal } from './hooks/useAuthPortal';
import { useDarkMode } from './hooks/useDarkMode';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { AuthGateScreen } from './components/AuthGateScreen';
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
    <div dir="rtl" className="min-h-dvh w-full flex flex-col items-center justify-center p-6 bg-[#F4F7F9] dark:bg-[#0D1318]">
      <div className="flex flex-col items-center gap-4 text-center">
        <img src="/logo-icon.png" alt="NexoraEDU" className="w-16 h-16 rounded-2xl shadow-lg" />
        <div className="font-black text-lg text-slate-900 dark:text-white">NexoraEDU</div>
        <div className="w-7 h-7 rounded-full border-3 border-slate-200 dark:border-[#243447] border-t-[#10B981] animate-spin" />
        <p className="text-xs font-bold text-slate-500 dark:text-slate-400">جارٍ التحقق من الجلسة...</p>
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
