import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSidebarPin } from '../hooks/useSidebarPin';
import { AdminBrandLogo, AdminBrandMark } from './AdminBrandLogo';
import { AdminNotificationsBell } from './AdminNotificationsBell';
import { AmbientBg, ThemeSwitch } from '../components/ThemeSwitch';
import {
  Activity,
  GraduationCap,
  HardDrive,
  Home,
  KeyRound,
  LifeBuoy,
  LogOut,
  Megaphone,
  Menu,
  MessageCircle,
  MonitorSmartphone,
  Pin,
  PinOff,
  Receipt,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  UserCog,
  Users,
  Video,
  Workflow,
  X,
} from 'lucide-react';
import type {
  AdminPermissions,
  AdminTeamMember,
  SupportTicket,
  TeacherWorkspace,
  UserProfile,
} from '../types/models';
import { ReplyModal } from './modals';
import { OverviewPage } from './OverviewPage';
import { TeachersPage } from './TeachersPage';
import { StatusPage } from './StatusPage';
const MarketplacePage = lazy(() => import('./MarketplacePage').then((m) => ({ default: m.MarketplacePage })));
const TransactionsLedgerPage = lazy(() => import('./TransactionsLedgerPage').then((m) => ({ default: m.TransactionsLedgerPage })));
const AdminPayoutsPage = lazy(() => import('./AdminPayoutsPage').then((m) => ({ default: m.AdminPayoutsPage })));
import { AssistantsPanel, ReportsPage, StudentsPage, SupportPage } from './InsightPages';
import { BillingPage } from './BillingPage';
import { countOpenAlerts } from '../lib/billingApi';
import { AdsPage } from './AdsPage';
import { BroadcastsPage } from './BroadcastsPage';
import { SecurityLogsPage } from './SecurityLogsPage';
const DevicesPage = lazy(() => import('./DevicesPage').then((m) => ({ default: m.DevicesPage })));
const StoragePage = lazy(() => import('./StoragePage').then((m) => ({ default: m.StoragePage })));
import { TeamPage } from './TeamPage';
import { InboxPage } from './InboxPage';
import { AdminSecuritySettingsPage } from '../components/ChangePasswordCard';
const AutomationsPage = lazy(() => import('./AutomationsPage').then((m) => ({ default: m.AutomationsPage })));
const MeetPage = lazy(() => import('./MeetPage').then((m) => ({ default: m.MeetPage })));
const WhatsAppPage = lazy(() => import('./whatsapp/WhatsAppPage').then((m) => ({ default: m.WhatsAppPage })));
const LandingContentPage = lazy(() => import('./LandingContentPage').then((m) => ({ default: m.LandingContentPage })));
import type { AdminPage, PageProps, WhatsAppTarget } from './pageTypes';
import { AdminSkeleton } from './ui';
import { useOwnerData } from './useOwnerData';

type NavItem = { id: AdminPage; label: string; icon: typeof Home };

const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: 'الرئيسية والمالية',
    items: [
      { id: 'overview', label: 'الرئيسية', icon: Home },
      { id: 'transactions', label: 'الماليات', icon: Receipt },
      { id: 'billing', label: 'مستحقات المدرسين', icon: Receipt },
    ],
  },
  {
    title: 'المدرسون والطلاب',
    items: [
      { id: 'teachers', label: 'المدرسون والسناتر', icon: GraduationCap },
      { id: 'students', label: 'قاعدة الطلاب الإجمالية', icon: Users },
    ],
  },
  {
    title: 'التواصل والدعم',
    items: [
      { id: 'support', label: 'الدعم والبريد', icon: LifeBuoy },
      { id: 'whatsapp', label: 'دردشات واتساب', icon: MessageCircle },
      { id: 'ads', label: 'إدارة الإعلانات', icon: Megaphone },
      { id: 'landing', label: 'محتوى صفحة الشرح والفيديوهات', icon: Video },
      { id: 'broadcasts', label: 'إرسال الإشعارات', icon: Send },
    ],
  },
  {
    title: 'النظام والأمان',
    items: [
      { id: 'team', label: 'فريق الإدارة والصلاحيات', icon: UserCog },
      { id: 'security', label: 'سجل الأمان والمحاولات', icon: ShieldAlert },
      { id: 'devices', label: 'الأجهزة وسجل الدخول', icon: MonitorSmartphone },
      { id: 'account_security', label: 'الأمان وتغيير كلمة المرور', icon: KeyRound },
      { id: 'status', label: 'حالة النظام', icon: Activity },
      { id: 'automations', label: 'الأوتوميشن', icon: Workflow },
      { id: 'meet', label: 'جوجل ميت للحصص', icon: Video },
      { id: 'storage', label: 'تنظيف التخزين', icon: HardDrive },
    ],
  },
];

/** The finance hub: one sidebar entry, four tabs. Order = default landing order. */
const MONEY_TABS: { id: AdminPage; label: string }[] = [
  { id: 'transactions', label: 'المعاملات' },
  { id: 'payouts', label: 'التسويات' },
  { id: 'reports', label: 'التقارير' },
];
const SUPPORT_TABS: { id: AdminPage; label: string }[] = [
  { id: 'support', label: 'تذاكر الدعم' },
  { id: 'inbox', label: 'البريد' },
];
const TEACHER_TABS: { id: AdminPage; label: string }[] = [
  { id: 'teachers', label: 'إدارة المدرسين' },
  { id: 'marketplace', label: 'الدليل والعمولات' },
  { id: 'assistants', label: 'المساعدون' },
];
const isTeacherPage = (p: AdminPage) => TEACHER_TABS.some((t) => t.id === p);
const isSupportPage = (p: AdminPage) => SUPPORT_TABS.some((t) => t.id === p);
/** The WhatsApp inbox has its own address, so it can be bookmarked. The other pages share "/". */
const WHATSAPP_PATH = '/whatsapp';
const isMoneyPage = (p: AdminPage) => MONEY_TABS.some((t) => t.id === p);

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
    case 'assistants':
      return Boolean(permissions.canManageSupport || permissions.canManageTeachers);
    case 'marketplace':
      return Boolean(permissions.canManageTeachers || permissions.canManageBilling);
    case 'transactions':
    case 'payouts':
    case 'billing':
      return permissions.canManageBilling;
    case 'students':
      return permissions.canViewStudents;
    case 'ads':
      return permissions.canManageAds;
    case 'broadcasts':
      return permissions.canSendBroadcasts;
    case 'support':
    case 'whatsapp':
      return permissions.canManageSupport;
    case 'inbox':
      return Boolean(permissions.canViewInbox || permissions.canReplyInbox);
    case 'team':
      return false;
    case 'automations':
      return Boolean(permissions.canManageAutomations);
    case 'landing':
    case 'storage':
    case 'meet':
      return isSuperAdmin;
    case 'security':
    case 'devices':
      return permissions.canViewSecurity;
    case 'account_security':
      return true;
    case 'status':
      return permissions.canViewStatus;
    case 'reports':
      return permissions.canViewReports;
  }
}

type ModalState = { kind: 'reply'; ticket: SupportTicket } | null;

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

  const visibleGroups = useMemo(
    () =>
      NAV_GROUPS.map((g) => ({
        title: g.title,
        items: g.items
          .map((item) => {
            if (item.id !== 'transactions') return item;
            // The finance entry lands on the first tab this admin may open.
            const first = MONEY_TABS.find((t) => canAccessPage(t.id, isSuperAdmin, perms));
            return first ? { ...item, id: first.id } : item;
          })
          .map((item) => {
            if (item.id !== 'teachers') return item;
            const first = TEACHER_TABS.find((t) => canAccessPage(t.id, isSuperAdmin, perms));
            return first ? { ...item, id: first.id } : item;
          })
          .map((item) => {
            if (item.id !== 'support' && item.id !== 'inbox') return item;
            const first = SUPPORT_TABS.find((t) => canAccessPage(t.id, isSuperAdmin, perms));
            return first ? { ...item, id: first.id } : item;
          })
          .filter((item) => canAccessPage(item.id, isSuperAdmin, perms)),
      })).filter((g) => g.items.length > 0),
    [isSuperAdmin, perms]
  );
  const visibleNav = useMemo(() => visibleGroups.flatMap((g) => g.items), [visibleGroups]);

  const [page, setPage] = useState<AdminPage>(() => {
    if (window.location.pathname === WHATSAPP_PATH && canAccessPage('whatsapp', isSuperAdmin, perms)) return 'whatsapp';
    try {
      const saved = sessionStorage.getItem('nexora_admin_active_page') as AdminPage | null;
      if (saved && (visibleNav.some((item) => item.id === saved) || ((isMoneyPage(saved) || isSupportPage(saved) || isTeacherPage(saved)) && canAccessPage(saved, isSuperAdmin, perms)))) return saved;
    } catch {
      // ignore storage errors
    }
    return visibleNav[0]?.id ?? 'overview';
  });
  useEffect(() => {
    try {
      sessionStorage.setItem('nexora_admin_active_page', page);
    } catch {
      // ignore storage errors
    }
    const path = window.location.pathname;
    if (page === 'whatsapp' && path !== WHATSAPP_PATH) window.history.replaceState(null, '', WHATSAPP_PATH);
    else if (page !== 'whatsapp' && path === WHATSAPP_PATH) window.history.replaceState(null, '', '/');
  }, [page]);
  const data = useOwnerData({ isSuperAdmin, permissions: perms }, page);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<ModalState>(null);
  const [whatsAppTarget, setWhatsAppTarget] = useState<WhatsAppTarget | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarPinned, toggleSidebarPin] = useSidebarPin();
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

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

  // Alerts and disputes waiting on the monthly bills; counted again on leaving that page
  const [billingOpen, setBillingOpen] = useState(0);
  const mayBill = canAccessPage('billing', isSuperAdmin, perms);
  const onBilling = page === 'billing';
  useEffect(() => {
    if (mayBill && !onBilling) countOpenAlerts().then(setBillingOpen).catch(() => undefined);
  }, [mayBill, onBilling]);

  const unresolvedCritical = data.securityLogs.filter(
    (l) => !l.resolved && (l.severity === 'CRITICAL' || l.severity === 'HIGH')
  ).length;

  const go = (p: AdminPage, s?: string) => {
    if (!canAccessPage(p, isSuperAdmin, perms)) {
      notify('ليس لديك صلاحية للوصول إلى هذا القسم.', 'err');
      return;
    }
    setPage(p);
    setWhatsAppTarget(null);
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
    openReply: (ticket) => setModal({ kind: 'reply', ticket }),
    openWhatsApp: (target) => {
      go('whatsapp', '');
      setWhatsAppTarget(target);
    },
    inspect: (ws) => {
      if (canInspect) onInspectWorkspace(ws);
    },
    canExport,
    canInspect,
    canReplyInbox: isSuperAdmin || Boolean(perms?.canReplyInbox),
  };

  const close = () => setModal(null);
  const done = () => void data.refresh();
  const railExpanded = sidebarPinned;

  const renderSidebarBody = (expanded: boolean, isDrawer: boolean) => (
    <>
      <div
        className={`h-[72px] shrink-0 flex items-center gap-3 border-b border-[var(--glass-border)] ${
          expanded ? 'px-5 justify-between' : 'justify-center px-2'
        }`}
      >
        {expanded ? <AdminBrandLogo markSize={38} tone="auto" /> : <AdminBrandMark size={36} className="shrink-0" />}
        {isDrawer ? (
          <button
            type="button"
            aria-label="إغلاق القائمة"
            onClick={() => setMenuOpen(false)}
            className="min-w-10 min-h-10 flex items-center justify-center rounded-full glass-pill-btn cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        ) : expanded ? (
          <button
            type="button"
            onClick={toggleSidebarPin}
            title={sidebarPinned ? 'طي القائمة' : 'تثبيت القائمة'}
            aria-label={sidebarPinned ? 'طي القائمة' : 'تثبيت القائمة'}
            aria-pressed={sidebarPinned}
            className={`min-w-9 min-h-9 flex items-center justify-center rounded-full transition cursor-pointer ${
              sidebarPinned
                ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-border)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--glass-bg-soft)]'
            }`}
          >
            {sidebarPinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
          </button>
        ) : null}
      </div>

      <nav className={`p-3 space-y-4 flex-1 overflow-y-auto ${!expanded ? '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden' : ''}`}>
        {!expanded && !isDrawer ? (
          <button
            type="button"
            onClick={toggleSidebarPin}
            title="توسيع القائمة"
            aria-label="توسيع القائمة"
            className="w-full min-h-10 flex items-center justify-center rounded-full glass-pill-btn text-[var(--accent)] cursor-pointer"
          >
            <Pin className="w-4 h-4" />
          </button>
        ) : null}
        {visibleGroups.map((group) => (
          <div key={group.title} className="space-y-1">
            {expanded ? (
              <div className="px-3 pb-1 text-[10px] font-bold tracking-wide text-[var(--text-subtle)]">
                {group.title}
              </div>
            ) : (
              <div className="mx-3 my-1 border-t border-[var(--glass-border)]" />
            )}
            {group.items.map(({ id, label, icon: Icon }) => {
              const badge = id === 'security' ? unresolvedCritical : id === 'billing' ? billingOpen : 0;
              const showBadge = badge > 0;
              const active = page === id || (isMoneyPage(id) && isMoneyPage(page)) || (isSupportPage(id) && isSupportPage(page)) || (isTeacherPage(id) && isTeacherPage(page));
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => go(id, '')}
                  title={!expanded ? label : undefined}
                  aria-label={label}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full min-h-10 flex items-center gap-3 rounded-full text-xs font-bold text-start transition cursor-pointer ${
                    expanded ? 'px-3.5 py-2.5' : 'justify-center px-0 py-2.5'
                  } ${
                    active
                      ? 'accent-btn'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--glass-bg-soft)]'
                  }`}
                >
                  <span className="relative shrink-0">
                    <Icon className="w-4 h-4" />
                    {!expanded && showBadge ? (
                      <span className="absolute -top-1 -end-1 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-[var(--bg-base)]" />
                    ) : null}
                  </span>
                  {expanded ? <span className="flex-1 truncate">{label}</span> : null}
                  {expanded && id === 'teachers' && data.workspaces.length ? (
                    <span className={`text-[10px] tabular-nums ${active ? 'opacity-90' : 'text-[var(--text-subtle)]'}`}>
                      {data.workspaces.length}
                    </span>
                  ) : null}
                  {expanded && showBadge ? (
                    <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold tabular-nums">
                      {badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
    </>
  );

  return (
    <div className="h-dvh overflow-hidden flex bg-[var(--bg-base)] text-[var(--text-main)] relative">
      <AmbientBg />

      {/* Mobile / tablet drawer backdrop */}
      {menuOpen ? (
        <div
          className="no-print fixed inset-0 z-40 bg-black/50 backdrop-blur-sm lg:hidden"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      {/* Mobile / tablet RTL Glass Slide-Over Drawer */}
      <aside
        aria-label="القائمة الرئيسية"
        aria-hidden={!menuOpen}
        className={`no-print lg:hidden fixed inset-y-3 start-3 z-50 w-72 max-w-[85vw] overflow-y-auto rounded-[28px] glass-strong flex flex-col transition-[transform,visibility] duration-300 ${
          menuOpen ? 'translate-x-0 visible' : 'translate-x-[120%] invisible'
        }`}
      >
        {renderSidebarBody(true, true)}
      </aside>

      {/* Desktop Floating Glass Sidebar */}
      <aside
        aria-label="القائمة الرئيسية"
        className={`no-print hidden lg:flex fixed top-3 bottom-3 start-3 z-40 flex-col rounded-[28px] glass-strong overflow-x-hidden overflow-y-auto transition-[width] duration-200 ease-out ${
          railExpanded ? 'w-68' : 'w-[74px]'
        }`}
      >
        {renderSidebarBody(railExpanded, false)}
      </aside>

      {/* Main Column */}
      <div
        className={`relative z-10 flex-1 min-w-0 flex flex-col overflow-y-auto overflow-x-hidden transition-[margin] duration-200 ${
          sidebarPinned ? 'lg:ms-[292px]' : 'lg:ms-[98px]'
        }`}
      >
        {/* Floating Glass Top Pill Bar */}
        <header className="no-print shrink-0 pt-3 px-3 sm:px-5 lg:px-6">
          <div className="glass-strong rounded-[28px] sm:rounded-full px-3 sm:px-4 min-h-14 py-1.5 flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3">
            <button
              type="button"
              aria-label="فتح القائمة"
              className="lg:hidden glass-pill-btn w-11 h-11 flex items-center justify-center rounded-full shrink-0 cursor-pointer"
              onClick={() => setMenuOpen((o) => !o)}
            >
              <Menu className="w-4 h-4" />
            </button>
            <AdminBrandMark size={32} className="lg:hidden shrink-0" />
            <button
              type="button"
              aria-label={sidebarPinned ? 'طي القائمة' : 'توسيع القائمة'}
              title={sidebarPinned ? 'طي القائمة' : 'توسيع القائمة'}
              className="hidden lg:flex glass-pill-btn w-11 h-11 items-center justify-center rounded-full shrink-0 cursor-pointer"
              onClick={toggleSidebarPin}
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="order-last basis-full sm:order-none sm:basis-0 sm:flex-1 min-w-0 sm:max-w-xl relative">
              <Search className="w-4 h-4 absolute start-3.5 top-1/2 -translate-y-1/2 text-[var(--text-subtle)] pointer-events-none" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  // These pages filter by this box themselves.
                  if (!['teachers', 'ads', 'transactions'].includes(page) && canAccessPage('teachers', isSuperAdmin, perms)) {
                    setPage('teachers');
                  }
                }}
                placeholder="ابحث عن مدرس، سنتر، أو كود..."
                aria-label="ابحث عن مدرس أو سنتر أو كود"
                className="w-full min-h-11 ps-10 pe-3 py-2 rounded-full bg-[var(--glass-bg-soft)] border border-[var(--glass-border)] text-base sm:text-sm text-[var(--text-main)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--accent-border)] transition"
              />
            </div>

            <div className="flex items-center gap-1.5 ms-auto shrink-0">
              <ThemeSwitch isDark={isDark} onToggle={onToggleDark} compact />
              <button
                type="button"
                title="تحديث البيانات"
                aria-label="تحديث البيانات"
                onClick={done}
                className="glass-pill-btn w-11 h-11 flex items-center justify-center rounded-full cursor-pointer transition"
              >
                <RefreshCw className={`w-4 h-4 ${data.fetching ? 'animate-spin text-[var(--accent)]' : ''}`} />
              </button>
              <AdminNotificationsBell
                uid={profile.userId}
                data={data}
                isSuperAdmin={isSuperAdmin}
                permissions={perms}
                onNavigate={(target) => go(target, '')}
              />
              <button
                type="button"
                title="تسجيل الخروج"
                aria-label="تسجيل الخروج"
                onClick={onLogout}
                className="glass-pill-btn w-11 h-11 flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-rose-500 cursor-pointer transition"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        <main className="p-3 sm:p-5 lg:p-6 flex-1 space-y-5">
          {data.error ? (
            <div className="glass-card rounded-2xl p-3.5 border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-200 text-xs font-semibold">
              تعذر تحميل بعض البيانات: {data.error}
            </div>
          ) : null}
          {visibleNav.length === 0 ? (
            <div className="glass-card rounded-[26px] p-8 text-center text-sm font-bold text-[var(--text-muted)]">
              لا توجد صلاحيات مفعّلة لحسابك حالياً — تواصل مع مالك المنصة.
            </div>
          ) : data.loading ? (
            <AdminSkeleton />
          ) : isMoneyPage(page) ? (
            <div className="space-y-5">
              <div className="flex flex-wrap gap-2" role="tablist" aria-label="أقسام الماليات">
                {MONEY_TABS.filter((t) => canAccessPage(t.id, isSuperAdmin, perms)).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={page === t.id}
                    onClick={() => go(t.id, '')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
                      page === t.id ? 'accent-btn' : 'glass-card text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {page === 'transactions' ? (
                <Suspense fallback={<AdminSkeleton />}>
                  <TransactionsLedgerPage {...props} />
                </Suspense>
              ) : page === 'payouts' ? (
                <Suspense fallback={<AdminSkeleton />}>
                  <AdminPayoutsPage {...props} />
                </Suspense>
              ) : (
                <ReportsPage {...props} />
              )}
            </div>
          ) : page === 'overview' ? (
            <OverviewPage {...props} />
          ) : isTeacherPage(page) ? (
            <div className="space-y-5">
              <div className="flex flex-wrap gap-2" role="tablist" aria-label="أقسام المدرسين">
                {TEACHER_TABS.filter((t) => canAccessPage(t.id, isSuperAdmin, perms)).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={page === t.id}
                    onClick={() => go(t.id, '')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
                      page === t.id ? 'accent-btn' : 'glass-card text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {page === 'teachers' ? (
                <TeachersPage {...props} />
              ) : page === 'assistants' ? (
                <AssistantsPanel {...props} canToggle={isSuperAdmin || Boolean(perms?.canManageSupport)} />
              ) : (
                <Suspense fallback={<AdminSkeleton />}>
                  <MarketplacePage
                    {...props}
                    canReview={isSuperAdmin || Boolean(perms?.canManageTeachers)}
                    canBill={isSuperAdmin || Boolean(perms?.canManageBilling)}
                  />
                </Suspense>
              )}
            </div>
          ) : page === 'status' ? (
            <StatusPage {...props} />
          ) : page === 'billing' ? (
            <BillingPage {...props} />
          ) : page === 'students' ? (
            <StudentsPage {...props} />
          ) : page === 'ads' ? (
            <AdsPage {...props} />
          ) : page === 'landing' && isSuperAdmin ? (
            <Suspense fallback={<AdminSkeleton />}>
              <LandingContentPage {...props} />
            </Suspense>
          ) : page === 'broadcasts' ? (
            <BroadcastsPage {...props} />
          ) : page === 'whatsapp' ? (
            <Suspense fallback={<AdminSkeleton />}>
              <WhatsAppPage {...props} target={whatsAppTarget} canOpenTeachers={canAccessPage('teachers', isSuperAdmin, perms)} />
            </Suspense>
          ) : isSupportPage(page) ? (
            <div className="space-y-5">
              <div className="flex flex-wrap gap-2" role="tablist" aria-label="أقسام الدعم">
                {SUPPORT_TABS.filter((t) => canAccessPage(t.id, isSuperAdmin, perms)).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={page === t.id}
                    onClick={() => go(t.id, '')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
                      page === t.id ? 'accent-btn' : 'glass-card text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {page === 'support' ? <SupportPage {...props} /> : <InboxPage {...props} />}
            </div>
          ) : page === 'automations' && canAccessPage('automations', isSuperAdmin, perms) ? (
            <Suspense
              fallback={
                <div className="space-y-4" aria-busy="true">
                  <div className="h-7 w-48 rounded-full nx-skel" />
                  <div className="glass-card rounded-[26px] p-5 h-[420px]">
                    <div className="h-full rounded-2xl nx-skel opacity-60" />
                  </div>
                </div>
              }
            >
              <AutomationsPage {...props} />
            </Suspense>
          ) : page === 'meet' && isSuperAdmin ? (
            <Suspense fallback={<div className="glass-card rounded-[26px] h-72 animate-pulse" aria-busy="true" />}>
              <MeetPage {...props} />
            </Suspense>
          ) : page === 'team' && isSuperAdmin ? (
            <TeamPage {...props} />
          ) : page === 'security' ? (
            <SecurityLogsPage {...props} canDelete={isSuperAdmin} />
          ) : page === 'devices' ? (
            <Suspense fallback={<div className="glass-card rounded-[26px] h-72 animate-pulse" aria-busy="true" />}>
              <DevicesPage {...props} />
            </Suspense>
          ) : page === 'storage' && isSuperAdmin ? (
            <Suspense fallback={<div className="glass-card rounded-[26px] h-72 animate-pulse" aria-busy="true" />}>
              <StoragePage {...props} />
            </Suspense>
          ) : page === 'account_security' ? (
            <AdminSecuritySettingsPage email={profile.email} displayName={profile.displayName} notify={notify} />
          ) : (
            <ReportsPage {...props} />
          )}
        </main>
      </div>

      {modal?.kind === 'reply' ? <ReplyModal ticket={modal.ticket} onClose={close} onDone={done} /> : null}

      {toast ? (
        <div
          role="status"
          className={`no-print fixed bottom-5 end-5 z-[60] px-4 py-3 rounded-full glass-strong text-xs font-bold border ${
            toast.tone === 'err' ? 'border-rose-500/40 text-rose-500' : 'border-[var(--accent-border)] text-[var(--text-main)]'
          }`}
        >
          {toast.text}
        </div>
      ) : null}
    </div>
  );
}
