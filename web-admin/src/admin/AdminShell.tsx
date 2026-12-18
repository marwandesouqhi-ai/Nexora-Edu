import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSidebarPin } from '../hooks/useSidebarPin';
import { AdminBrandLogo, AdminBrandMark } from './AdminBrandLogo';
import { AdminNotificationsBell } from './AdminNotificationsBell';
import {
  Activity,
  BarChart3,
  CreditCard,
  GraduationCap,
  Home,
  LifeBuoy,
  LogOut,
  Inbox,
  Mail,
  Megaphone,
  Menu,
  Moon,
  Package,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sun,
  UserCog,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import type {
  AdminPermissions,
  AdminTeamMember,
  PlatformPayment,
  PlatformPlan,
  SupportTicket,
  TeacherWorkspace,
  UserProfile,
} from '../types/models';
import { InvoiceModal, PaymentModal, PlanModal, ReplyModal } from './modals';
import { OverviewPage } from './OverviewPage';
import { TeachersPage } from './TeachersPage';
import { PaymentsPage, PlansPage } from './BillingPages';
import { StatusPage } from './StatusPage';
import { RequestsPage } from './RequestsPage';
import { ReportsPage, StudentsPage, SupportPage } from './InsightPages';
import { AdsPage } from './AdsPage';
import { BroadcastsPage } from './BroadcastsPage';
import { SecurityLogsPage } from './SecurityLogsPage';
import { TeamPage } from './TeamPage';
import { InboxPage } from './InboxPage';
const AutomationsPage = lazy(() => import('./AutomationsPage').then((m) => ({ default: m.AutomationsPage })));
import type { AdminPage, PageProps } from './pageTypes';
import { AdminSkeleton } from './ui';
import { useOwnerData } from './useOwnerData';

const NAV: { id: AdminPage; label: string; icon: typeof Home }[] = [
  { id: 'overview', label: 'لوحة التحكم الرئيسية', icon: Home },
  { id: 'teachers', label: 'إدارة المدرسين والسناتر', icon: GraduationCap },
  { id: 'plans', label: 'باقات الاشتراكات والخطط', icon: Package },
  { id: 'payments', label: 'المدفوعات والفواتير', icon: CreditCard },
  { id: 'requests', label: 'طلبات الترقية', icon: Inbox },
  { id: 'students', label: 'قاعدة الطلاب الإجمالية', icon: Users },
  { id: 'ads', label: 'إدارة الإعلانات', icon: Megaphone },
  { id: 'broadcasts', label: 'إرسال الإشعارات', icon: Send },
  { id: 'support', label: 'الدعم الفني', icon: LifeBuoy },
  { id: 'inbox', label: 'بريد الدعم', icon: Mail },
  { id: 'team', label: 'فريق الإدارة والصلاحيات', icon: UserCog },
  { id: 'security', label: 'سجل الأمان والمحاولات', icon: ShieldAlert },
  { id: 'status', label: 'حالة النظام', icon: Activity },
  { id: 'automations', label: 'الأوتوميشن', icon: Workflow },
  { id: 'reports', label: 'التقارير المالية والأرباح', icon: BarChart3 },
];

function canAccessPage(
  page: AdminPage,
  isSuperAdmin: boolean,
  permissions?: AdminPermissions | null
): boolean {
  if (isSuperAdmin) return true;
  if (!permissions) return false;
  switch (page) {
    case 'overview':
      return permissions.canViewOverview;
    case 'teachers':
      return permissions.canManageTeachers;
    case 'plans':
    case 'payments':
    case 'requests':
      return permissions.canManageBilling;
    case 'students':
      return permissions.canViewStudents;
    case 'ads':
      return permissions.canManageAds;
    case 'broadcasts':
      return permissions.canSendBroadcasts;
    case 'support':
      return permissions.canManageSupport;
    case 'inbox':
      return Boolean(permissions.canViewInbox || permissions.canReplyInbox);
    case 'team':
      return false; // owner only: granting this would let a member escalate their own access
    case 'automations':
      return Boolean(permissions.canManageAutomations);
    case 'security':
      return permissions.canViewSecurity;
    case 'status':
      return permissions.canViewStatus;
    case 'reports':
      return permissions.canViewReports;
  }
}

type ModalState =
  | { kind: 'payment'; workspaceCode?: string }
  | { kind: 'plan'; plan?: PlatformPlan }
  | { kind: 'invoice'; payment: PlatformPayment }
  | { kind: 'reply'; ticket: SupportTicket }
  | null;

export function AdminShell({
  profile,
  isSuperAdmin,
  adminMember,
  isDark,
  onToggleDark,
  onLogout,
  onInspectWorkspace,
}: {
  profile: UserProfile;
  isSuperAdmin: boolean;
  adminMember: AdminTeamMember | null;
  isDark: boolean;
  onToggleDark: () => void;
  onLogout: () => void;
  onInspectWorkspace: (ws: TeacherWorkspace) => void;
}) {
  const perms = adminMember?.permissions ?? null;
  const canInspect = isSuperAdmin || Boolean(perms?.canInspectWorkspaces);
  const canExport = isSuperAdmin || Boolean(perms?.canExportData);
  const visibleNav = useMemo(
    () => NAV.filter((item) => canAccessPage(item.id, isSuperAdmin, perms)),
    [isSuperAdmin, perms]
  );
  const [page, setPage] = useState<AdminPage>(() => visibleNav[0]?.id ?? 'overview');
  const data = useOwnerData({ isSuperAdmin, permissions: perms }, page);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<ModalState>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [railHover, setRailHover] = useState(false);
  const [sidebarPinned, toggleSidebarPin] = useSidebarPin();
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!canAccessPage(page, isSuperAdmin, perms) && visibleNav[0]) {
      setPage(visibleNav[0].id);
    }
  }, [page, isSuperAdmin, perms, visibleNav]);

  const notify = (text: string, tone: 'ok' | 'err' = 'ok') => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ text, tone });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  };

  const unresolvedCritical = data.securityLogs.filter(
    (l) => !l.resolved && (l.severity === 'CRITICAL' || l.severity === 'HIGH')
  ).length;

  const go = (p: AdminPage, s?: string) => {
    if (!canAccessPage(p, isSuperAdmin, perms)) {
      notify('ليس لديك صلاحية للوصول إلى هذا القسم.', 'err');
      return;
    }
    setPage(p);
    if (s !== undefined) setSearch(s);
    setMenuOpen(false);
  };

  const props: PageProps = {
    data,
    ownerUid: profile.userId,
    isDark,
    search,
    go,
    notify,
    openPayment: (workspaceCode) => setModal({ kind: 'payment', workspaceCode }),
    openInvoice: (payment) => setModal({ kind: 'invoice', payment }),
    openPlan: (plan) => setModal({ kind: 'plan', plan }),
    openReply: (ticket) => setModal({ kind: 'reply', ticket }),
    inspect: (ws) => {
      if (canInspect) onInspectWorkspace(ws);
    },
    canExport,
    canInspect,
    canReplyInbox: isSuperAdmin || Boolean(perms?.canReplyInbox),
  };

  const close = () => setModal(null);
  const done = () => void data.refresh();

  const railExpanded = sidebarPinned || railHover;

  /** Shared sidebar content. `expanded` = labels visible; `isDrawer` = mobile overlay. */
  const renderSidebarBody = (expanded: boolean, isDrawer: boolean) => (
    <>
      <div
        className={`h-[72px] shrink-0 flex items-center gap-3 border-b border-white/5 ${
          expanded ? 'px-5 justify-between' : 'justify-center px-2'
        }`}
      >
        {expanded ? <AdminBrandLogo markSize={40} /> : <AdminBrandMark size={36} className="shrink-0" />}
        {isDrawer ? (
          <button
            type="button"
            aria-label="إغلاق القائمة"
            onClick={() => setMenuOpen(false)}
            className="min-w-11 min-h-11 flex items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        ) : expanded ? (
          <button
            type="button"
            onClick={toggleSidebarPin}
            title={sidebarPinned ? 'طي القائمة' : 'تثبيت القائمة'}
            aria-label={sidebarPinned ? 'طي القائمة' : 'تثبيت القائمة'}
            aria-pressed={sidebarPinned}
            className={`min-w-9 min-h-9 flex items-center justify-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer ${
              sidebarPinned ? 'bg-[#06B6D4]/20 text-[#22D3EE]' : 'text-slate-300 hover:bg-white/10'
            }`}
          >
            {sidebarPinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
          </button>
        ) : null}
      </div>
      <nav className="p-3 space-y-1 flex-1 overflow-y-auto">
        {visibleNav.map(({ id, label, icon: Icon }) => {
          const showBadge = id === 'security' && unresolvedCritical > 0;
          return (
            <button
              key={id}
              type="button"
              onClick={() => go(id, '')}
              title={!expanded ? label : undefined}
              aria-label={label}
              aria-current={page === id ? 'page' : undefined}
              className={`w-full min-h-11 flex items-center gap-3 rounded-xl text-sm font-bold text-right transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 ${
                expanded ? 'px-3.5 py-3' : 'justify-center px-0 py-3'
              } ${page === id ? 'bg-[#06B6D4]/15 text-white ring-1 ring-[#06B6D4]/40' : 'text-slate-300 hover:bg-white/5'}`}
            >
              <span className="relative shrink-0">
                <Icon className={`w-5 h-5 ${page === id ? 'text-[#06B6D4]' : ''}`} />
                {!expanded && showBadge ? (
                  <span className="absolute -top-1 -end-1 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-[#0B1424]" />
                ) : null}
              </span>
              {expanded ? <span className="flex-1 truncate">{label}</span> : null}
              {expanded && id === 'teachers' && data.workspaces.length ? (
                <span className="text-[10px] text-slate-400">({data.workspaces.length})</span>
              ) : null}
              {expanded && showBadge ? (
                <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-black">
                  {unresolvedCritical}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>
    </>
  );


  return (
    <div className="h-dvh overflow-hidden flex bg-[#F4F7F9] dark:bg-[#0D1318] text-slate-900 dark:text-white">
      {/* Mobile / tablet drawer backdrop */}
      {menuOpen ? (
        <div
          className="no-print fixed inset-0 z-40 bg-black/50 backdrop-blur-xs lg:hidden"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      {/* Mobile / tablet RTL overlay drawer */}
      <aside
        aria-label="القائمة الرئيسية"
        aria-hidden={!menuOpen}
        className={`no-print lg:hidden fixed inset-y-0 start-0 z-50 w-72 max-w-[85vw] overflow-y-auto bg-[#0B1424] text-slate-200 border-e border-white/5 shadow-2xl flex flex-col transition-[transform,visibility] duration-300 ${
          menuOpen ? 'translate-x-0 visible' : 'translate-x-full invisible'
        }`}
      >
        {renderSidebarBody(true, true)}
      </aside>

      {/* Desktop expanding floating rail */}
      <aside
        aria-label="القائمة الرئيسية"
        onMouseEnter={() => setRailHover(true)}
        onMouseLeave={() => setRailHover(false)}
        className={`no-print hidden lg:flex fixed top-3 bottom-3 start-3 z-40 flex-col rounded-2xl border border-white/10 bg-[#0B1424]/90 backdrop-blur-md text-slate-200 shadow-xl overflow-x-hidden overflow-y-auto transition-[width] duration-200 ease-out ${
          railExpanded ? 'w-64' : 'w-[72px]'
        }`}
      >
        {renderSidebarBody(railExpanded, false)}
      </aside>

      {/* Main */}
      <div
        className={`flex-1 min-w-0 flex flex-col overflow-y-auto overflow-x-hidden transition-[margin] duration-200 ${
          sidebarPinned ? 'lg:ms-[280px]' : 'lg:ms-[96px]'
        }`}
      >
        <header className="no-print min-h-[72px] py-2 sm:py-0 px-4 lg:px-6 flex flex-wrap sm:flex-nowrap shrink-0 items-center gap-x-3 gap-y-2 bg-white dark:bg-[#131D27] text-slate-900 dark:text-white border-b border-slate-200 dark:border-[#243447] sticky top-0 z-30">
          <button
            type="button"
            aria-label="فتح القائمة"
            className="lg:hidden min-w-11 min-h-11 flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-[#1B2836] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <Menu className="w-5 h-5" />
          </button>
          <AdminBrandMark size={32} className="lg:hidden shrink-0" />
          <div className="order-last basis-full sm:order-none sm:basis-auto flex-1 max-w-xl relative">
            <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (page !== 'teachers' && page !== 'payments' && canAccessPage('teachers', isSuperAdmin, perms)) {
                  setPage('teachers');
                }
              }}
              placeholder="ابحث عن مدرس، سنتر، كود، أو رقم فاتورة..."
              aria-label="ابحث عن مدرس أو سنتر أو كود أو رقم فاتورة"
              className="w-full ps-9 pe-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B2836] border border-slate-200 dark:border-[#243447] text-base sm:text-sm placeholder:text-slate-400 outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/40"
            />
          </div>
          <div className="flex items-center gap-1.5 ms-auto">
            <button
              type="button"
              title="تحديث البيانات"
              aria-label="تحديث البيانات"
              onClick={done}
              className="min-w-10 min-h-10 flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-[#1B2836] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
            >
              <RefreshCw className={`w-5 h-5 ${data.fetching ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              title="تبديل المظهر"
              aria-label="تبديل المظهر"
              onClick={onToggleDark}
              className="min-w-10 min-h-10 flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-[#1B2836] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
            >
              {isDark ? <Sun className="w-5 h-5 text-amber-300" /> : <Moon className="w-5 h-5" />}
            </button>
            <AdminNotificationsBell
              uid={profile.userId}
              data={data}
              isSuperAdmin={isSuperAdmin}
              permissions={perms}
              onNavigate={(target) => go(target, '')}
            />
            <div className="hidden sm:block text-right mx-2">
              <div className="text-sm font-bold">{profile.displayName}</div>
              <div className="flex items-center gap-1.5 justify-end text-[10px] text-slate-500 dark:text-slate-400">
                <span className="relative flex w-1.5 h-1.5" title="النظام يعمل">
                  <span className="absolute inline-flex w-full h-full rounded-full bg-[#06B6D4] opacity-60 animate-ping" />
                  <span className="relative inline-flex w-1.5 h-1.5 rounded-full bg-[#06B6D4]" />
                </span>
                <span className="px-1.5 py-px rounded bg-[#06B6D4]/15 text-[#06B6D4] font-black">
                  {isSuperAdmin ? 'Super Admin' : adminMember?.roleTitle || 'فريق الإدارة'}
                </span>
              </div>
            </div>
            <button
              type="button"
              title="تسجيل الخروج"
              aria-label="تسجيل الخروج"
              onClick={onLogout}
              className="min-w-10 min-h-10 flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-[#1B2836] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </header>

        <main className="p-4 lg:p-8 flex-1">
          {data.error ? (
            <div className="mb-4 p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs">
              تعذر تحميل بعض البيانات: {data.error}
            </div>
          ) : null}
          {visibleNav.length === 0 ? (
            <div className="p-8 text-center text-sm font-bold text-slate-500 dark:text-slate-400">
              لا توجد صلاحيات مفعّلة لحسابك حالياً — تواصل مع مالك المنصة.
            </div>
          ) : data.loading ? (
            <AdminSkeleton />
          ) : page === 'overview' ? (
            <OverviewPage {...props} />
          ) : page === 'teachers' ? (
            <TeachersPage {...props} />
          ) : page === 'plans' ? (
            <PlansPage {...props} />
          ) : page === 'payments' ? (
            <PaymentsPage {...props} />
          ) : page === 'requests' ? (
            <RequestsPage {...props} />
          ) : page === 'status' ? (
            <StatusPage {...props} />
          ) : page === 'students' ? (
            <StudentsPage {...props} />
          ) : page === 'ads' ? (
            <AdsPage {...props} />
          ) : page === 'broadcasts' ? (
            <BroadcastsPage {...props} />
          ) : page === 'support' ? (
            <SupportPage {...props} />
          ) : page === 'inbox' ? (
            <InboxPage {...props} />
          ) : page === 'automations' && isSuperAdmin ? (
            <Suspense fallback={<div className="p-6 text-sm opacity-70">جارٍ التحميل…</div>}>
              <AutomationsPage {...props} />
            </Suspense>
          ) : page === 'team' && isSuperAdmin ? (
            <TeamPage {...props} />
          ) : page === 'security' ? (
            <SecurityLogsPage {...props} />
          ) : (
            <ReportsPage {...props} />
          )}
        </main>
      </div>

      {modal?.kind === 'payment' ? (
        <PaymentModal
          ownerUid={profile.userId}
          workspaces={data.workspaces}
          plans={data.plans}
          preselected={modal.workspaceCode}
          onClose={close}
          onDone={done}
        />
      ) : null}
      {modal?.kind === 'plan' ? <PlanModal plan={modal.plan} onClose={close} onDone={done} /> : null}
      {modal?.kind === 'invoice' ? <InvoiceModal payment={modal.payment} onClose={close} /> : null}
      {modal?.kind === 'reply' ? <ReplyModal ticket={modal.ticket} onClose={close} onDone={done} /> : null}

      {toast ? (
        <div
          role="status"
          className={`no-print fixed bottom-5 end-5 z-[60] px-4 py-3 rounded-2xl bg-[#0F172A] text-white text-xs font-bold shadow-xl border ${
            toast.tone === 'err' ? 'border-red-500' : 'border-[#10B981]'
          }`}
        >
          {toast.text}
        </div>
      ) : null}
    </div>
  );
}
