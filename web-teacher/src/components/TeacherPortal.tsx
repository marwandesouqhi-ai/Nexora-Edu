import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Menu as MenuIcon } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { doc, getDoc, onSnapshot, type DocumentSnapshot } from 'firebase/firestore';
import {
  ArrowRight,
  BookOpen,
  Copy,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  LogOut,
  Megaphone,
  Moon,
  Plus,
  Link2,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Shield,
  Sun,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { LayoutGrid, Rocket, X as CloseIcon } from 'lucide-react';
import { db } from '../lib/firebase';
import {
  createAssistantAccount,
  createExamResult,
  createOrUpdateStudent,
  createSupportTicket,
  createTeacherExpense,
  deleteStudentRecord,
  deleteTeacherExpense,
  fetchAnnouncementsPage,
  fetchAssistantsAndInvites,
  fetchExamsPage,
  fetchMonthSubscriptionsPage,
  fetchSchedules,
  fetchAllStudents,
  fetchStudentsPage,
  fetchStudentByUid,
  fetchStudyMaterials,
  fetchSupportTickets,
  fetchTeacherExpensesPage,
  fetchWorkspaceAggregates,
  fetchWorkspaceSummary,
  getOrCreateWorkspaceCryptoKey,
  recordAttendanceEntry,
  recordBulkAttendanceBatch,
  saveSubscriptionPayment,
  searchStudentsPrefix,
  sendGroupAnnouncement,
  updateStaffPermissions,
} from '../lib/firestoreApi';
import { installTelemetryFlushListeners, setTelemetryTeacher } from '../lib/telemetryTracker';
import {
  normalizeArabicName,
  withTitle,
  currentMonthKey,
  downloadStudentQrCardPng,
  exportXlsx,
  printTable,
  formatCurrency,
  openWhatsApp,
  todayDateKey,
  type ParsedFaslyQr,
} from '../lib/utils';
import { DailyLimitError } from '../lib/dailyLimits';
import type {
  AttendanceSessionDoc,
  AttendanceStatus,
  ExamResult,
  GroupAnnouncement,
  PlanFeatures,
  StaffAccess,
  Student,
  Subscription,
  TeacherExpense,
  UserProfile,
} from '../types/models';
const TeacherDashboard = lazy(() => import('./TeacherDashboard').then((m) => ({ default: m.TeacherDashboard })));
const QrScannerModal = lazy(() => import('./QrScannerModal').then((m) => ({ default: m.QrScannerModal })));
const CollectionPie = lazy(() => import('./CollectionPie'));
import { ConfirmDialog, PaymentModal, StudentFormModal } from './TeacherModals';
import { StudentImportModal } from './StudentImportModal';
import { StudentReadySheet } from './StudentReadySheet';
import { BrandingSettingsModal } from './addons/BrandingSettingsModal';
import { ParentDailyDigestModal } from './addons/ParentDailyDigestModal';

// Heavy add-on views stay out of the main bundle until opened.
const QuestionBankSection = lazy(() =>
  import('./addons/QuestionBankSection').then((m) => ({ default: m.QuestionBankSection }))
);
import type { ImportRow } from '../lib/studentImport';
import { portalLink, publishPortalCard } from '../lib/portalApi';
import { absenceMessage, examMessage, welcomeMessage, paymentReceiptMessage, paymentReminderMessage } from '../lib/whatsappTemplates';
import { MyPlanSection } from './MyPlan';
import { FeatureLockBadge, PlanUsageCard, TierLockPill, UpgradeModal, type UpgradeReason } from './PlanUsage';
import { InstallAndNotifyBanner } from './InstallAndNotifyBanner';
import { NotificationsInbox } from './NotificationsInbox';
import { AmbientBg, ThemeSwitch } from './ThemeSwitch';
import { AdBannerSlot } from './ads/AdBannerSlot';
import { FEATURE_REGISTRY, isFeatureEnabled, type FeatureKey } from '../lib/featureFlags';
import { isAtLimit, usePlanUsage } from '../hooks/usePlanUsage';
import { userMessage } from '../lib/userMessage';

type PortalTab =
  | 'dashboard'
  | 'students'
  | 'attendance'
  | 'subscriptions'
  | 'assistants'
  | 'announcements'
  | 'academics'
  | 'finance'
  | 'myplan'
  | 'support';

const TOP_TABS: [PortalTab, string][] = [
  ['dashboard', 'الرئيسية'],
  ['students', 'الطلاب'],
  ['subscriptions', 'المالية'],
  ['academics', 'الامتحانات'],
];

interface TeacherPortalProps {
  profile: UserProfile;
  userEmail: string;
  staffAccess: StaffAccess | null;
  workspaceTeacherId: string;
  workspaceTeacherName: string;
  workspaceSubject?: string | null;
  isOwnerInspecting: boolean;
  onExitInspection?: () => void;
  isDark: boolean;
  onToggleDark: () => void;
  onLogout: () => void;
}


export function TeacherPortal({
  profile,
  userEmail,
  staffAccess,
  workspaceTeacherId,
  workspaceTeacherName,
  workspaceSubject,
  isOwnerInspecting,
  onExitInspection,
  isDark,
  onToggleDark,
  onLogout,
}: TeacherPortalProps) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<PortalTab>('dashboard');
  const [moreOpen, setMoreOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [dateKey, setDateKey] = useState(todayDateKey());
  const [monthKey, setMonthKey] = useState(currentMonthKey());
  const [selectedGroup, setSelectedGroup] = useState<string>('الكل');
  const [searchText, setSearchText] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Cursor pagination state for students & sub-lists
  const [extraStudents, setExtraStudents] = useState<Student[]>([]);
  const [lastVisibleDoc, setLastVisibleDoc] = useState<DocumentSnapshot | null>(null);
  const [hasMoreStudents, setHasMoreStudents] = useState(false);

  const [extraSubs, setExtraSubs] = useState<Subscription[]>([]);
  const [subsCursor, setSubsCursor] = useState<DocumentSnapshot | null>(null);
  const [hasMoreSubs, setHasMoreSubs] = useState(false);

  const [extraAnnouncements, setExtraAnnouncements] = useState<GroupAnnouncement[]>([]);
  const [annCursor, setAnnCursor] = useState<DocumentSnapshot | null>(null);
  const [hasMoreAnn, setHasMoreAnn] = useState(false);

  const [extraExams, setExtraExams] = useState<ExamResult[]>([]);
  const [examsCursor, setExamsCursor] = useState<DocumentSnapshot | null>(null);
  const [hasMoreExams, setHasMoreExams] = useState(false);

  const [extraExpenses, setExtraExpenses] = useState<TeacherExpense[]>([]);
  const [expCursor, setExpCursor] = useState<DocumentSnapshot | null>(null);
  const [hasMoreExp, setHasMoreExp] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Modals
  const [showQrModal, setShowQrModal] = useState(false);
  const [studentFormTarget, setStudentFormTarget] = useState<Student | null | undefined>(undefined);
  const [readyStudent, setReadyStudent] = useState<Student | null>(null);
  const [readySent, setReadySent] = useState({ guardian: false, student: false });
  const [deleteStudentTarget, setDeleteStudentTarget] = useState<Student | null>(null);
  const [deletingStudent, setDeletingStudent] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<{
    student: Student;
    sub: Subscription | null;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<UpgradeReason | null>(null);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [showWelcome, setShowWelcome] = useState<boolean>(() => {
    try {
      return localStorage.getItem('nexora_new_teacher_welcome') === '1';
    } catch {
      return false;
    }
  });

  // RBAC flags
  const isAssistant = profile.accountMode === 'ASSISTANT' && !isOwnerInspecting;
  const canScanQr = !isAssistant || Boolean(staffAccess?.canScanQr);
  const canManageStudents = !isAssistant || Boolean(staffAccess?.canManageStudents);
  const canManageSubscriptions = !isAssistant || Boolean(staffAccess?.canManageSubscriptions);
  const canSendGroupMessages = !isAssistant || Boolean(staffAccess?.canSendGroupMessages);
  const canManageAssistants = !isAssistant;
  const canViewFinance = !isAssistant;

  // Subscription plan limits + usage + feature flags (instant unlock on Admin approval)
  const planUsage = usePlanUsage(workspaceTeacherId, isAssistant, {
    onPlanActivated: (planName) => showToast(`🎉 تمت الموافقة على الترقية! تم تفعيل باقة ${planName} فوراً`),
  });

  // Track read telemetry cleanly (1 buffered flush/min max, disabled for assistants & inspection)
  useEffect(() => {
    const enabled = !isAssistant && !isOwnerInspecting;
    setTelemetryTeacher(workspaceTeacherId, enabled);
    if (!enabled) return;
    return installTelemetryFlushListeners(workspaceTeacherId);
  }, [workspaceTeacherId, isAssistant, isOwnerInspecting]);
  const activeFeatures: PlanFeatures = planUsage.usage?.features ?? {
    whatsappAlerts: false,
    qrAttendance: false,
    nfcAttendance: false,
    examsModule: false,
    financialReports: false,
    multiTeacher: false,
  };

  const hasFeature = (key: FeatureKey): boolean =>
    isOwnerInspecting ||
    isFeatureEnabled(
      {
        planFeatures: activeFeatures,
        customFeatureOverrides: planUsage.usage?.customFeatureOverrides,
      },
      key
    );

  // Centre identity (customBranding add-on); falls back to the NexoraEDU look.
  const branding = hasFeature('customBranding') ? planUsage.usage?.branding ?? null : null;
  const centerTitle = branding?.centerName?.trim() || 'NexoraEDU';
  const centerLogo = branding?.logoDataUrl || '/icon-192.png';
  const [addonModal, setAddonModal] = useState<'branding' | 'digest' | null>(null);
  const openAddon = (key: FeatureKey) => {
    // each add-on lives in the page where it is used; the header pill just takes the teacher there
    if (key === 'customBranding') setTab('myplan');
    else if (key === 'parentDailyDigest') setTab('attendance');
    else if (key === 'aiQuestionBank') {
      setQbOpen(true);
      setTab('academics');
    }
  };
  const [qbOpen, setQbOpen] = useState(false);

  const requireFeature = (
    key: keyof PlanFeatures,
    title: string,
    description: string,
    requiredTier: string
  ): boolean => {
    if (hasFeature(key)) return true;
    setUpgradeReason({
      kind: 'feature',
      featureKey: key,
      title,
      description,
      requiredTier,
    });
    return false;
  };

  const sendWelcome = (stu: Student, forGuardian: boolean) => {
    if (!requireFeature('whatsappAlerts', 'رسائل وتنبيهات واتساب السريعة', 'إرسال الأكواد والتنبيهات وإيصالات الدفع بضغطة زر عبر واتساب متاح في باقة Pro وما فوق.', 'Pro')) return;
    const phone = forGuardian ? stu.guardianPhone || stu.phone : stu.phone;
    openWhatsApp(
      phone,
      welcomeMessage({
        studentName: stu.fullName,
        teacherName: workspaceTeacherName,
        code: stu.joinCode,
        guardianCode: stu.guardianCode,
        forGuardian,
      })
    );
    if (readyStudent?.id === stu.id) setReadySent((p) => ({ ...p, [forGuardian ? 'guardian' : 'student']: true }));
  };
  const copyPortalLinkFor = async (stu: Student) => {
    try {
      const written = await publishPortalCard(stu);
      if (written === 0) {
        showToast('أضف رقم هاتف الطالب أو ولي الأمر أولاً لإنشاء رابط البوابة');
        return;
      }
      const url = portalLink(stu.joinCode);
      try {
        await navigator.clipboard.writeText(url);
        showToast('تم نسخ رابط بوابة الطالب / ولي الأمر');
      } catch {
        try {
          const ta = document.createElement('textarea');
          ta.value = url;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          showToast('تم نسخ رابط بوابة الطالب / ولي الأمر');
        } catch {
          showToast('تعذر النسخ التلقائي — حاول مرة أخرى');
        }
      }
    } catch {
      showToast('تعذر تجهيز رابط البوابة — حاول مرة أخرى');
    }
  };

  const [showImport, setShowImport] = useState(false);
  const [topMoreOpen, setTopMoreOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === 'Escape') setTopMoreOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const importStudents = async (rows: ImportRow[], progress: (done: number) => void) => {
    if (!cryptoKey && !keyFetched) throw new Error('جاري تجهيز التشفير، حاول بعد ثوانٍ.');
    const existing = await fetchAllStudents(workspaceTeacherId, cryptoKey);
    const keyOf = (name: string, phone?: string | null) => `${normalizeArabicName(name)}|${(phone || '').replace(/\D/g, '').slice(-10)}`;
    const seen = new Set(existing.map((s) => keyOf(s.fullName, s.guardianPhone || s.phone)));
    const fresh = rows.filter((r) => {
      const k = keyOf(r.fullName, r.guardianPhone || r.phone);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (!isOwnerInspecting) {
      const u = await planUsage.fresh();
      if (u.maxStudents != null && u.students + fresh.length > u.maxStudents) {
        throw new Error(`باقتك تسمح بإضافة ${Math.max(0, u.maxStudents - u.students)} طالب فقط، والملف فيه ${fresh.length} جديد.`);
      }
    }
    const nextGroups = new Set(groups);
    let added = 0;
    try {
      for (const row of fresh) {
        nextGroups.add(row.groupName);
        await createOrUpdateStudent({
          teacherId: workspaceTeacherId,
          teacherName: workspaceTeacherName,
          subject: workspaceSubject || undefined,
          cryptoKey,
          ...row,
          nextGroupsCount: nextGroups.size,
        });
        progress(++added);
      }
    } catch {
      throw new Error(`تمت إضافة ${added} طالب ثم توقف الاستيراد (حد الباقة أو الصلاحيات أو الاتصال).`);
    } finally {
      await qc.invalidateQueries();
    }
    const skipped = rows.length - fresh.length;
    return `تمت إضافة ${added} طالب${skipped ? `، وتم تخطي ${skipped} مكرر` : ''}.`;
  };

  const openAddStudent = async () => {
    if (!isOwnerInspecting) {
      const u = await planUsage.fresh();
      if (isAtLimit(u.students, u.maxStudents)) {
        setUpgradeReason({ kind: 'students', max: u.maxStudents });
        return;
      }
    }
    setStudentFormTarget(null);
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  // Debounce 450ms for prefix search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchText.trim()), 450);
    return () => clearTimeout(t);
  }, [searchText]);

  // Per-workspace AES-256-GCM key
  const { data: cryptoKey = null, isFetched: keyFetched } = useQuery({
    queryKey: ['ws-key', workspaceTeacherId],
    queryFn: () => getOrCreateWorkspaceCryptoKey(workspaceTeacherId),
    enabled: canManageStudents,
    staleTime: 30 * 60 * 1000,
  });

  // Single-doc summary + server aggregates (fallback only when summary doc doesn't exist yet)
  const { data: summary, isFetched: summaryFetched } = useQuery({
    queryKey: ['ws-summary', workspaceTeacherId],
    queryFn: () => fetchWorkspaceSummary(workspaceTeacherId),
    staleTime: 2 * 60 * 1000,
  });

  const { data: aggregates } = useQuery({
    queryKey: ['ws-agg', workspaceTeacherId, monthKey],
    queryFn: () => fetchWorkspaceAggregates(workspaceTeacherId, monthKey),
    enabled: canManageSubscriptions && summaryFetched && !summary,
    staleTime: 2 * 60 * 1000,
  });

  // First page of students (limit 25)
  const {
    data: firstPageData,
    isFetching: loadingStudents,
    isError: studentsError,
    refetch: refetchStudents,
  } = useQuery({
    queryKey: ['ws-students-p1', workspaceTeacherId, Boolean(cryptoKey)],
    queryFn: async () => {
      const res = await fetchStudentsPage(workspaceTeacherId, cryptoKey, null, 25);
      setLastVisibleDoc(res.lastVisible);
      setHasMoreStudents(res.hasMore);
      setExtraStudents([]);
      return res;
    },
    enabled: !canManageStudents || keyFetched,
    staleTime: 2 * 60 * 1000,
  });

  // Debounced server prefix search (>= 2 chars)
  const { data: searchedStudents = [] } = useQuery({
    queryKey: ['ws-students-search', workspaceTeacherId, debouncedSearch, Boolean(cryptoKey)],
    queryFn: () => searchStudentsPrefix(workspaceTeacherId, debouncedSearch, cryptoKey),
    enabled: debouncedSearch.length >= 2 && (!canManageStudents || keyFetched),
    staleTime: 60 * 1000,
  });

  const allLoadedStudents = useMemo(() => {
    const base = firstPageData?.students || [];
    const map = new Map<string, Student>();
    base.forEach((s) => map.set(s.id, s));
    extraStudents.forEach((s) => map.set(s.id, s));
    if (debouncedSearch.length >= 2) {
      searchedStudents.forEach((s) => map.set(s.id, s));
    }
    return Array.from(map.values());
  }, [firstPageData, extraStudents, searchedStudents, debouncedSearch]);

  const studentsForExport = async (): Promise<Student[]> => {
    if (debouncedSearch) return filteredStudents;
    const all = await fetchAllStudents(workspaceTeacherId, null).catch(() => null);
    if (!all) {
      showToast('تعذر جلب كل الطلاب: تم تصدير الطلاب المعروضين فقط');
      return filteredStudents;
    }
    return selectedGroup === 'الكل' ? all : all.filter((s) => s.groupName === selectedGroup);
  };

  const groups = useMemo(() => {
    const set = new Set<string>();
    allLoadedStudents.forEach((s) => s.groupName && set.add(s.groupName));
    return Array.from(set).sort();
  }, [allLoadedStudents]);

  const filteredStudents = useMemo(() => {
    return allLoadedStudents.filter((s) => {
      if (selectedGroup !== 'الكل' && s.groupName !== selectedGroup) return false;
      if (debouncedSearch) {
        const fold = (v: string) => normalizeArabicName(v).toLowerCase();
        const q = fold(debouncedSearch);
        return (
          fold(s.fullName).includes(q) ||
          s.joinCode.toLowerCase().includes(q) ||
          fold(s.groupName).includes(q)
        );
      }
      return true;
    });
  }, [allLoadedStudents, selectedGroup, debouncedSearch]);

  // Single-doc real-time listener on /attendance_sessions/{teacherId}_{dateKey}
  const [attendanceSession, setAttendanceSession] = useState<AttendanceSessionDoc>({
    teacherId: workspaceTeacherId,
    dateKey,
    entries: {},
  });

  useEffect(() => {
    // the header QR button works from every tab and must see the current sheet
    if (tab !== 'dashboard' && tab !== 'attendance' && !showQrModal) return;
    const unsub = onSnapshot(
      doc(db, 'attendance_sessions', `${workspaceTeacherId}_${dateKey}`),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setAttendanceSession({
            teacherId: workspaceTeacherId,
            dateKey,
            entries: (data.entries as AttendanceSessionDoc['entries']) || {},
          });
        } else {
          setAttendanceSession({ teacherId: workspaceTeacherId, dateKey, entries: {} });
        }
      },
      () => {
      // keep what is on screen for this day; never show another day's sheet
      setAttendanceSession((prev) =>
        prev?.dateKey === dateKey && prev.teacherId === workspaceTeacherId
          ? prev
          : { teacherId: workspaceTeacherId, dateKey, entries: {} }
      );
      showToast('تعذر تحميل كشف الحضور');
    }
    );
    return () => unsub();
  }, [workspaceTeacherId, dateKey, tab, showQrModal]);

  const { data: monthSubsPage = [], isFetching: loadingSubs } = useQuery({
    queryKey: ['ws-subs', workspaceTeacherId, monthKey],
    queryFn: async () => {
      const page = await fetchMonthSubscriptionsPage(workspaceTeacherId, monthKey, null, 25);
      setSubsCursor(page.lastVisible);
      setHasMoreSubs(page.hasMore);
      setExtraSubs([]);
      return page.items;
    },
    enabled: canManageSubscriptions && (tab === 'subscriptions' || tab === 'attendance'),
    staleTime: 2 * 60 * 1000,
  });

  const monthSubs = useMemo(() => {
    const map = new Map<string, Subscription>();
    monthSubsPage.forEach((s) => map.set(s.id, s));
    extraSubs.forEach((s) => map.set(s.id, s));
    return Array.from(map.values());
  }, [monthSubsPage, extraSubs]);

  const subsByStudentId = useMemo(() => {
    const map = new Map<string, Subscription>();
    monthSubs.forEach((s) => map.set(s.studentId, s));
    return map;
  }, [monthSubs]);

  const { data: announcementsPage = [] } = useQuery({
    queryKey: ['ws-announcements', workspaceTeacherId],
    queryFn: async () => {
      const page = await fetchAnnouncementsPage(workspaceTeacherId, null, 25);
      setAnnCursor(page.lastVisible);
      setHasMoreAnn(page.hasMore);
      setExtraAnnouncements([]);
      return page.items;
    },
    enabled: tab === 'announcements',
    staleTime: 2 * 60 * 1000,
  });

  const announcements = useMemo(() => {
    const map = new Map<string, GroupAnnouncement>();
    announcementsPage.forEach((a) => map.set(a.id, a));
    extraAnnouncements.forEach((a) => map.set(a.id, a));
    return Array.from(map.values());
  }, [announcementsPage, extraAnnouncements]);

  const { data: assistantsData } = useQuery({
    queryKey: ['ws-assistants', workspaceTeacherId],
    queryFn: () => fetchAssistantsAndInvites(workspaceTeacherId),
    enabled: tab === 'assistants' && canManageAssistants,
    staleTime: 2 * 60 * 1000,
  });

  const { data: examsPage = [] } = useQuery({
    queryKey: ['ws-exams', workspaceTeacherId],
    queryFn: async () => {
      const page = await fetchExamsPage(workspaceTeacherId, null, 25);
      setExamsCursor(page.lastVisible);
      setHasMoreExams(page.hasMore);
      setExtraExams([]);
      return page.items;
    },
    enabled: tab === 'academics',
    staleTime: 2 * 60 * 1000,
  });

  const exams = useMemo(() => {
    const map = new Map<string, ExamResult>();
    examsPage.forEach((e) => map.set(e.id, e));
    extraExams.forEach((e) => map.set(e.id, e));
    return Array.from(map.values());
  }, [examsPage, extraExams]);

  const { data: schedules = [] } = useQuery({
    queryKey: ['ws-schedules', workspaceTeacherId],
    queryFn: () => fetchSchedules(workspaceTeacherId),
    enabled: tab === 'academics',
    staleTime: 2 * 60 * 1000,
  });

  const { data: materials = [] } = useQuery({
    queryKey: ['ws-materials', workspaceTeacherId],
    queryFn: () => fetchStudyMaterials(workspaceTeacherId),
    enabled: tab === 'academics',
    staleTime: 2 * 60 * 1000,
  });

  const { data: expensesPage = [] } = useQuery({
    queryKey: ['ws-expenses', workspaceTeacherId, monthKey],
    queryFn: async () => {
      const page = await fetchTeacherExpensesPage(workspaceTeacherId, monthKey, null, 25);
      setExpCursor(page.lastVisible);
      setHasMoreExp(page.hasMore);
      setExtraExpenses([]);
      return page.items;
    },
    enabled: tab === 'finance' && canViewFinance,
    staleTime: 2 * 60 * 1000,
  });

  const expenses = useMemo(() => {
    const map = new Map<string, TeacherExpense>();
    expensesPage.forEach((e) => map.set(e.id, e));
    extraExpenses.forEach((e) => map.set(e.id, e));
    return Array.from(map.values());
  }, [expensesPage, extraExpenses]);

  const { data: myTickets = [] } = useQuery({
    queryKey: ['ws-my-tickets', profile.userId],
    queryFn: () => fetchSupportTickets(profile.userId),
    enabled: tab === 'support',
    staleTime: 2 * 60 * 1000,
  });

  // KPI metrics
  const totalStudentsCount = Math.max(
    allLoadedStudents.length,
    aggregates?.totalStudentsCount || 0,
    summary?.activeStudentsCount || 0
  );
  const presentTodayCount = Object.values(attendanceSession.entries).filter(
    (e) => e.status === 'PRESENT' || e.status === 'LATE'
  ).length;
  const absentTodayCount = Object.values(attendanceSession.entries).filter(
    (e) => e.status === 'ABSENT'
  ).length;
  const attendancePct =
    totalStudentsCount > 0 ? Math.min(100, Math.round((presentTodayCount * 100) / totalStudentsCount)) : 0;

  const totalExpected = Math.max(
    allLoadedStudents.reduce((acc, s) => acc + s.monthlyFee, 0),
    summary?.totalExpectedMonthlyFee || 0
  );
  const totalCollected = Math.max(
    monthSubs.reduce((acc, s) => acc + s.paidAmount, 0),
    aggregates?.monthlyCollectedSum || 0
  );
  const remainingDue = Math.max(0, totalExpected - totalCollected);
  const collectionPct =
    totalExpected > 0 ? Math.min(100, Math.round((totalCollected * 100) / totalExpected)) : 0;

  const handleLoadMoreStudents = async () => {
    if (!lastVisibleDoc) return;
    const res = await fetchStudentsPage(workspaceTeacherId, cryptoKey, lastVisibleDoc, 25);
    setExtraStudents((prev) => [...prev, ...res.students]);
    setLastVisibleDoc(res.lastVisible);
    setHasMoreStudents(res.hasMore);
  };

  const handleQrScan = async (parsed: ParsedFaslyQr): Promise<string> => {
    let stu: Student | undefined | null = parsed.studentId
      ? allLoadedStudents.find((s) => s.id === parsed.studentId)
      : allLoadedStudents.find((s) => s.studentUid === parsed.studentUid);
    if (!stu && parsed.studentId) {
      // not in the loaded pages; phone fields stay encrypted, which attendance does not use
      const snap = await getDoc(doc(db, 'students', parsed.studentId));
      const d = snap.data();
      if (d && d.teacherId === workspaceTeacherId && d.isDeleted !== true) stu = { ...d, id: snap.id } as Student;
    } else if (!stu && parsed.studentUid) {
      stu = await fetchStudentByUid(workspaceTeacherId, parsed.studentUid);
    }
    if (!stu) {
      throw new Error(
        parsed.studentId
          ? 'لم يتم العثور على الطالب في قائمة المساحة الحالية'
          : 'هذا الطالب غير مسجّل في مساحتك. أضفه أولاً أو اربط حسابه بكود الانضمام.'
      );
    }
    const prev = attendanceSession.entries[stu.id];
    const isSecondScan = Boolean(prev?.checkInTime && !prev?.checkOutTime);
    // a card left in front of the camera must not check the student straight out
    if (isSecondScan && Date.now() - (prev?.checkInMillis ?? 0) < 5 * 60 * 1000) {
      return `حضور ${stu.fullName} مسجّل بالفعل`;
    }
    await recordAttendanceEntry({
      teacherId: workspaceTeacherId,
      student: stu,
      dateKey,
      status: isSecondScan ? prev?.status || 'PRESENT' : 'PRESENT',
      recordedByUid: profile.userId,
      recordedByRole: isOwnerInspecting
        ? 'PLATFORM_OWNER'
        : isAssistant
        ? 'ASSISTANT'
        : 'TEACHER',
      recordedViaQr: true,
      isCheckOut: isSecondScan,
      existingSession: attendanceSession,
    });
    return isSecondScan
      ? `تم تسجيل انصراف ${stu.fullName} بنجاح`
      : `تم تسجيل حضور ${stu.fullName} بنجاح`;
  };

  const assistantsLocked =
    !isOwnerInspecting &&
    Boolean(planUsage.usage) &&
    planUsage.usage!.maxAssistants === 0 &&
    (planUsage.usage!.assistants ?? 0) === 0;

  const navItems: {
    id: PortalTab;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
    lockedTier?: string;
    lockedLimitKind?: 'assistants';
    lockMeta?: { key: keyof PlanFeatures; title: string; desc: string; tier: string };
  }[] = [
    { id: 'dashboard', label: 'لوحة التحكم', icon: <LayoutDashboard className="w-4 h-4" />, visible: true },
    { id: 'students', label: 'الطلاب والمجموعات', icon: <Users className="w-4 h-4" />, visible: true },
    { id: 'attendance', label: 'كشف الحضور السريع', icon: <UserCheck className="w-4 h-4" />, visible: true },
    { id: 'subscriptions', label: 'الاشتراكات والمدفوعات', icon: <CreditCard className="w-4 h-4" />, visible: canManageSubscriptions },
    {
      id: 'assistants',
      label: 'إدارة المساعدين',
      icon: <Shield className="w-4 h-4" />,
      visible: canManageAssistants,
      lockedTier: assistantsLocked ? 'Pro' : undefined,
      lockedLimitKind: assistantsLocked ? 'assistants' : undefined,
    },
    { id: 'announcements', label: 'رسائل المجموعات', icon: <Megaphone className="w-4 h-4" />, visible: canSendGroupMessages },
    {
      id: 'academics',
      label: 'الامتحانات والجدول',
      icon: <GraduationCap className="w-4 h-4" />,
      visible: true,
      lockedTier: !isOwnerInspecting && !hasFeature('examsModule') ? 'Plus' : undefined,
    },
    {
      id: 'finance',
      label: 'المصروفات والأرباح',
      icon: <Wallet className="w-4 h-4" />,
      visible: canViewFinance,
      lockedTier: hasFeature('financialReports') ? undefined : 'Pro',
      lockMeta: {
        key: 'financialReports',
        title: 'المصروفات وصافي الأرباح والتقارير المالية',
        desc: 'متابعة المصروفات التشغيلية وحساب صافي الربح الشهري متاحة في باقة Pro وما فوق.',
        tier: 'Pro',
      },
    },
    { id: 'myplan', label: 'اشتراكي والترقية', icon: <Rocket className="w-4 h-4" />, visible: !isAssistant && !isOwnerInspecting },
    { id: 'support', label: 'الدعم الفني', icon: <LifeBuoy className="w-4 h-4" />, visible: !isOwnerInspecting },
  ];


  const selectNavItem = (item: (typeof navItems)[number]) => {
    if (item.lockedLimitKind === 'assistants') {
      setUpgradeReason({ kind: 'assistants', max: 0 });
      setDrawerOpen(false);
      return;
    }
    if (item.lockMeta && !requireFeature(item.lockMeta.key, item.lockMeta.title, item.lockMeta.desc, item.lockMeta.tier)) {
      setDrawerOpen(false);
      return;
    }
    setTab(item.id);
    setDrawerOpen(false);
  };


  /** Shared sidebar content. `expanded` = labels visible; `isDrawer` = mobile overlay (no pin button, 44px targets). */
  const renderSidebarBody = (expanded: boolean, isDrawer: boolean) => (
    <>
      <div>
        <div className={`flex items-center gap-3 mb-5 ${expanded ? 'px-1 py-2' : 'justify-center py-2'}`}>
          <img src={centerLogo} alt={centerTitle} className="w-10 h-10 rounded-xl shadow-sm shrink-0 object-contain" />
          {expanded ? (
            <div className="min-w-0 flex-1">
              <div className="font-black text-lg text-[#10B981] leading-tight truncate">{centerTitle}</div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                {isAssistant ? 'بوابة مساعد المعلم' : 'منصة المعلم والمساعدين'}
              </div>
            </div>
          ) : null}
          {isDrawer ? (
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="إغلاق القائمة"
              className="min-w-11 min-h-11 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-[#1B2836] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
            >
              <CloseIcon className="w-5 h-5" />
            </button>
          ) : null}
        </div>

        <nav className="space-y-1">
          {navItems
            .filter((n) => n.visible)
            .map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectNavItem(item)}
                  title={!expanded ? item.label : undefined}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full min-h-11 flex items-center gap-3 rounded-full text-sm font-bold transition cursor-pointer ${
                    expanded ? 'justify-between px-4 py-2.5' : 'justify-center px-0 py-2.5'
                  } ${
                    active
                      ? 'accent-btn'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--glass-bg-soft)]'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span className="relative shrink-0">
                      {item.icon}
                      {!expanded && item.lockedTier ? (
                        <span className="absolute -top-1 -end-1 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-[#131D27]" />
                      ) : null}
                    </span>
                    {expanded ? <span className="truncate">{item.label}</span> : null}
                  </span>
                  {expanded && item.lockedTier ? (
                    <span className="flex items-center gap-1 shrink-0">
                      <span className="text-[10px] font-black text-amber-600 dark:text-amber-400">{item.lockedTier}</span>
                      <Lock className="w-3.5 h-3.5 text-amber-500" />
                    </span>
                  ) : null}
                </button>
              );
            })}
        </nav>
      </div>

      <div className="space-y-2 pt-4 mt-4 border-t border-slate-200 dark:border-[#243447]">
        {expanded ? <PlanUsageCard usage={planUsage.usage} showAssistants={canManageAssistants} /> : null}
        <button
          type="button"
          onClick={() => {
            setInstallGuideOpen(true);
            setDrawerOpen(false);
          }}
          title={!expanded ? 'تثبيت التطبيق والإشعارات' : undefined}
          aria-label="تثبيت التطبيق والإشعارات"
          className={`w-full min-h-11 flex items-center gap-2 rounded-xl text-xs font-bold text-[#0E7490] dark:text-[#22D3EE] bg-[#06B6D4]/10 hover:bg-[#06B6D4]/20 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 ${
            expanded ? 'px-3.5 py-2' : 'justify-center'
          }`}
        >
          <QrCode className="w-4 h-4 shrink-0" />
          {expanded ? <span>تثبيت التطبيق والإشعارات</span> : null}
        </button>
        {expanded ? (
          <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#1B2836] text-[11px] flex items-center gap-2 text-emerald-700 dark:text-[#34D399] font-bold">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>تشفير معزول AES-256-GCM</span>
          </div>
        ) : null}
        <button
          type="button"
          onClick={onLogout}
          title={!expanded ? 'تسجيل الخروج' : undefined}
          aria-label="تسجيل الخروج"
          className={`w-full min-h-11 flex items-center gap-2 rounded-xl text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-[#3D161E] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 ${
            expanded ? 'px-3.5 py-2' : 'justify-center'
          }`}
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {expanded ? <span>تسجيل الخروج</span> : null}
        </button>
      </div>
    </>
  );


  const quickActions = (
    <>
      {canManageStudents ? (
        <button
          onClick={() => void openAddStudent()}
          className="min-h-10 px-3 py-2 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-bold flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">إضافة طالب</span>
        </button>
      ) : null}
      {canScanQr ? (
        <button
          onClick={() => {
            if (requireFeature('qrAttendance', 'تسجيل الحضور والانصراف بالـ QR', 'مسح كود QR بالكاميرا لتسجيل حضور وانصراف الطلاب تلقائياً متاح في باقة Pro وما فوق.', 'Pro')) {
              setShowQrModal(true);
            }
          }}
          className="min-h-10 px-3 py-2 rounded-xl bg-[#ECFDF5] dark:bg-[#10B981]/15 text-[#10B981] dark:text-[#34D399] text-xs font-bold flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
        >
          {hasFeature('qrAttendance') ? (
            <>
              <QrCode className="w-4 h-4" />
              <span className="hidden sm:inline">مسح QR</span>
            </>
          ) : (
            <>
              <span className="hidden sm:inline">مسح QR</span>
              <TierLockPill tier="Pro" />
            </>
          )}
        </button>
      ) : null}
    </>
  );

  // Rules already refuse writes for a suspended workspace; say so instead of letting each save fail.
  // Lifts by itself on reactivation through the workspace listener in usePlanUsage.
  if (!isOwnerInspecting && planUsage.usage?.subscriptionStatus === 'suspended') {
    return (
      <div className="min-h-dvh flex items-center justify-center p-6 bg-[#F4F7F9] dark:bg-[#0D1318] text-slate-900 dark:text-[#F8FAFC]">
        <div role="alert" className="max-w-md w-full p-7 rounded-3xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] text-center space-y-4">
          <h2 className="font-black text-lg">هذه المساحة موقوفة مؤقتاً</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {isAssistant
              ? 'تم إيقاف مساحة المعلم من إدارة المنصة. يرجى التواصل مع المعلم.'
              : 'تم إيقاف مساحتك من إدارة المنصة. بياناتك محفوظة، ويرجى التواصل مع الدعم لإعادة التفعيل.'}
          </p>
          <button onClick={onLogout} className="px-5 py-2.5 rounded-xl bg-red-600 text-white text-xs font-bold">
            تسجيل الخروج
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-dvh overflow-hidden flex bg-[var(--bg-base)] text-[var(--text-main)] relative">
      <AmbientBg />
      {/* Mobile / tablet drawer backdrop */}
      {drawerOpen ? (
        <div
          className="no-print fixed inset-0 z-40 bg-black/50 backdrop-blur-sm lg:hidden"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      {/* Mobile / tablet RTL overlay drawer */}
      <aside
        aria-label="القائمة الرئيسية"
        aria-hidden={!drawerOpen}
        className={`no-print lg:hidden fixed inset-y-3 start-3 z-50 w-72 max-w-[85vw] rounded-[28px] glass-strong flex flex-col justify-between p-4 overflow-y-auto transition-[transform,visibility] duration-300 ${
          drawerOpen ? 'translate-x-0 visible' : 'translate-x-[120%] invisible'
        }`}
      >
        {renderSidebarBody(true, true)}
      </aside>

      {/* Main Column */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 overflow-y-auto overflow-x-hidden">
        {isOwnerInspecting && onExitInspection ? (
          <div className="no-print bg-[var(--accent-soft)] text-[var(--accent)] border-b border-[var(--accent-border)] px-5 py-2.5 flex items-center justify-between text-xs font-bold backdrop-blur-md">
            <span>وضع الدعم الفني للمالك — تشاهد الآن مساحة: {withTitle(workspaceTeacherName)}</span>
            <button
              onClick={onExitInspection}
              className="px-3.5 py-1.5 rounded-full accent-btn flex items-center gap-1 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>العودة للوحة المالك</span>
            </button>
          </div>
        ) : null}

        {/* Floating Glass Top Pill Navbar */}
        <header className="no-print shrink-0 sticky top-0 z-30 pt-3 sm:pt-4 px-3 sm:px-5">
          <div className="max-w-7xl mx-auto glass-strong rounded-full px-3 sm:px-4 min-h-14 py-1.5 flex items-center justify-between gap-2">
            {/* Brand + mobile drawer trigger */}
            <div className="flex items-center gap-2 shrink-0 min-w-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="فتح القائمة"
                className="lg:hidden glass-pill-btn w-10 h-10 flex items-center justify-center rounded-full cursor-pointer shrink-0"
              >
                <MenuIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setTab('dashboard')}
                className="flex items-center gap-2.5 cursor-pointer min-w-0"
              >
                <img
                  src={centerLogo}
                  alt={centerTitle}
                  className="w-9 h-9 rounded-xl object-cover shrink-0 ring-1 ring-white/15 shadow-sm"
                />
                <span className="font-bold text-sm sm:text-base text-[var(--text-main)] truncate max-w-[9rem] sm:max-w-[12rem]">
                  {centerTitle}
                </span>
              </button>
            </div>

            {/* Center Compact Nav Links (Desktop) */}
            <nav aria-label="التنقل الرئيسي" className="hidden lg:flex items-center gap-1">
              {TOP_TABS.map(([id, label]) => {
                const item = navItems.find((n) => n.id === id);
                if (!item?.visible) return null;
                const active = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => selectNavItem(item)}
                    aria-current={active ? 'page' : undefined}
                    className={`min-h-9 px-3.5 rounded-full text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                      active
                        ? 'accent-btn'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--glass-bg-soft)]'
                    }`}
                  >
                    <span>{label}</span>
                    {item.lockedTier ? <Lock className="w-3 h-3 opacity-80" /> : null}
                  </button>
                );
              })}
              <div className="relative">
                <button
                  type="button"
                  aria-expanded={topMoreOpen}
                  onClick={() => setTopMoreOpen((o) => !o)}
                  className={`min-h-9 px-3.5 rounded-full text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                    TOP_TABS.some(([id]) => id === tab)
                      ? 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--glass-bg-soft)]'
                      : 'accent-btn'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>الإضافات</span>
                </button>
                {topMoreOpen ? (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setTopMoreOpen(false)} aria-hidden="true" />
                    <div className="absolute end-0 top-full mt-3 z-40 w-68 max-h-[75vh] overflow-y-auto p-2.5 rounded-[24px] glass-strong space-y-1">
                      {navItems
                        .filter((n) => n.visible && !TOP_TABS.some(([id]) => id === n.id))
                        .map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setTopMoreOpen(false);
                              selectNavItem(item);
                            }}
                            className={`w-full min-h-10 px-3 rounded-full text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                              tab === item.id
                                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'text-[var(--text-main)] hover:bg-[var(--glass-bg-soft)]'
                            }`}
                          >
                            {item.icon}
                            <span>{item.label}</span>
                            {item.lockedTier ? <Lock className="w-3 h-3 text-[var(--accent)] ms-auto" /> : null}
                          </button>
                        ))}
                      <div className="pt-2 mt-1 border-t border-[var(--glass-border)] space-y-2">
                        <PlanUsageCard usage={planUsage.usage} showAssistants={canManageAssistants} />
                        <button
                          type="button"
                          onClick={() => {
                            setTopMoreOpen(false);
                            onLogout();
                          }}
                          className="w-full min-h-10 px-3 rounded-full text-xs font-bold text-rose-600 dark:text-rose-400 flex items-center justify-center gap-2 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <LogOut className="w-4 h-4" />
                          <span>تسجيل الخروج</span>
                        </button>
                      </div>
                    </div>
                  </>
                ) : null}
              </div>
            </nav>

            {/* Quick Search (Ctrl+K), Theme Switch, Bell */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSearchOpen((v) => !v);
                  window.setTimeout(() => searchRef.current?.focus(), 40);
                }}
                aria-label="بحث سريع"
                title="بحث سريع (Ctrl+K)"
                className="glass-pill-btn h-10 px-2.5 sm:px-3.5 rounded-full flex items-center gap-2 text-xs text-[var(--text-muted)] cursor-pointer transition"
              >
                <Search className="w-4 h-4 text-[var(--accent)]" />
                <span className="hidden md:inline font-medium">بحث</span>
                <kbd className="hidden xl:inline text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--glass-bg)] border border-[var(--glass-border)] tabular-nums">
                  Ctrl+K
                </kbd>
              </button>
              <ThemeSwitch isDark={isDark} onToggle={onToggleDark} compact />
              {!isOwnerInspecting ? (
                <NotificationsInbox
                  uid={profile.userId}
                  role={isAssistant ? 'ASSISTANT' : 'TEACHER'}
                  ownerUid={workspaceTeacherId}
                  planId={planUsage.usage?.planId || 'starter'}
                  onNotifyToast={showToast}
                  onOpenInstallGuide={() => setInstallGuideOpen(true)}
                />
              ) : null}
            </div>
          </div>

          {searchOpen ? (
            <div className="max-w-xl mx-auto mt-2 glass-strong rounded-full px-4 py-1.5 flex items-center gap-2">
              <Search className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <input
                ref={searchRef}
                type="text"
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  if (e.target.value && tab === 'dashboard') setTab('students');
                }}
                placeholder="البحث عن طالب أو مجموعة أو كود..."
                aria-label="ابحث عن طالب أو مجموعة أو كود"
                className="w-full bg-transparent text-base sm:text-sm text-[var(--text-main)] placeholder:text-[var(--text-subtle)] outline-none py-1.5"
              />
              <button
                type="button"
                onClick={() => {
                  setSearchText('');
                  setSearchOpen(false);
                }}
                aria-label="إغلاق البحث"
                className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--glass-bg-soft)] cursor-pointer"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
          ) : null}
        </header>

        {/* Toast */}
        {toast ? (
          <div role="status" className="fixed bottom-24 md:bottom-5 end-5 z-50 px-4 py-3 rounded-full glass-strong text-[var(--text-main)] text-xs font-bold border border-[var(--accent-border)]">
            {toast}
          </div>
        ) : null}

        <main className="max-w-7xl w-full mx-auto px-3 sm:px-5 pt-4 sm:pt-5 pb-28 md:pb-8 space-y-5">
          <InstallAndNotifyBanner
            hideInlineBanners
            showTeacherShareButton
            externalGuideOpen={installGuideOpen}
            onCloseExternalGuide={() => setInstallGuideOpen(false)}
            pushContext={
              !isOwnerInspecting
                ? {
                    uid: profile.userId,
                    role: isAssistant ? 'ASSISTANT' : 'TEACHER',
                    ownerUid: workspaceTeacherId,
                  }
                : undefined
            }
          />
          {!isOwnerInspecting && planUsage.usage?.trialExpired ? (
            <div role="alert" className="p-4 rounded-2xl bg-amber-100 dark:bg-[#3B2B0C] border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-black text-sm">انتهت الفترة التجريبية — الحساب للقراءة فقط</div>
                <p className="text-xs mt-0.5">
                  {isAssistant
                    ? 'يمكنك الاطلاع على البيانات فقط. يرجى التواصل مع المعلم لترقية الباقة.'
                    : 'بياناتك محفوظة ويمكنك الاطلاع عليها، لكن لا يمكن الإضافة أو التعديل حتى ترقية الباقة.'}
                </p>
              </div>
              {!isAssistant ? (
                <button type="button" onClick={() => setTab('myplan')} className="px-3 py-1.5 rounded-xl bg-amber-900 text-white text-xs font-bold">
                  ترقية الباقة
                </button>
              ) : null}
            </div>
          ) : null}
          {showWelcome && !planUsage.usage?.trialExpired ? (
            <div className="p-4 rounded-2xl bg-gradient-to-l from-[#10B981]/15 to-[#06B6D4]/10 border border-[#10B981]/30 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-black text-sm text-slate-900 dark:text-white">
                  مرحباً بك في NexoraEDU، {withTitle(workspaceTeacherName)}!
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  تم تفعيل مساحتك المجانية (Starter) بنجاح — يمكنك الآن إضافة طلابك وإدارة الحضور والاشتراكات
                  {planUsage.usage && Number.isFinite(planUsage.usage.maxStudents) ? ` حتى ${planUsage.usage.maxStudents} طالب` : ''}
                  {planUsage.usage?.expiresAt ? ` مجاناً حتى ${planUsage.usage.expiresAt.toLocaleDateString('ar-EG')}` : ' مجاناً'}.
                </p>
              </div>
              <button
                onClick={() => {
                  setShowWelcome(false);
                  try {
                    localStorage.removeItem('nexora_new_teacher_welcome');
                  } catch {
                    /* ignore */
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-[#10B981] text-white text-xs font-bold"
              >
                بدء الاستخدام
              </button>
            </div>
          ) : null}
          {/* TAB: DASHBOARD */}
          {tab === 'dashboard' ? (
            <div className="space-y-5">
              <Suspense fallback={null}>
                <TeacherDashboard
                  teacherId={workspaceTeacherId}
                  teacherName={workspaceTeacherName}
                  todaySession={attendanceSession}
                  isDark={isDark}
                  canAttendance={canScanQr}
                  canFinance={canManageSubscriptions}
                  canManageStudents={canManageStudents}
                  onAddStudent={() => void openAddStudent()}
                  onScanQr={() => {
                    if (requireFeature('qrAttendance', 'تسجيل الحضور والانصراف بالـ QR', 'مسح كود QR بالكاميرا لتسجيل حضور وانصراف الطلاب تلقائياً متاح في باقة Pro وما فوق.', 'Pro')) {
                      setShowQrModal(true);
                    }
                  }}
                  showRevenueHistory={!isAssistant}
                  allowExport={() => requireFeature('financialReports', 'التقارير المالية وتصدير البيانات', 'تصدير تقارير الاشتراكات بصيغة Excel', 'Pro')}
                  canExams={isOwnerInspecting || hasFeature('examsModule')}
                  onNavigate={(target, group) => {
                    if (target === 'attendance') setDateKey(todayDateKey());
                    if (target === 'subscriptions') setMonthKey(currentMonthKey());
                    if (group) setSelectedGroup(group);
                    setTab(target);
                  }}
                  addonChips={(() => {
                    const activeAddons = Object.values(FEATURE_REGISTRY).filter(
                      (f) => f.category === 'addon' && f.status === 'live' && hasFeature(f.key) && !isOwnerInspecting
                    );
                    if (activeAddons.length === 0) return null;
                    const OPENABLE: FeatureKey[] = ['customBranding', 'parentDailyDigest', 'aiQuestionBank'];
                    return (
                      <div className="flex flex-wrap gap-2">
                        {activeAddons.map((addon) =>
                          OPENABLE.includes(addon.key) ? (
                            <button
                              key={addon.key}
                              type="button"
                              title={addon.description}
                              aria-label={`فتح ${addon.title}`}
                              onClick={() => openAddon(addon.key)}
                              className="glass-pill-btn min-h-9 px-3 py-1.5 rounded-full text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
                              <span>{addon.title}</span>
                            </button>
                          ) : (
                            <span
                              key={addon.key}
                              title={addon.description}
                              className="px-3 py-1.5 rounded-full bg-[var(--mint-soft)] text-[var(--mint)] text-[11px] font-bold"
                            >
                              {addon.title} ✓
                            </span>
                          )
                        )}
                      </div>
                    );
                  })()}
                />
              </Suspense>
              {!isOwnerInspecting && planUsage.usage?.planId === 'starter' && !hasFeature('hideAds') ? (
                <AdBannerSlot placement="teacher_starter" />
              ) : null}
            </div>
          ) : null}

          {/* TAB: STUDENTS */}
          {tab === 'students' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 overflow-x-auto">
                  {['الكل', ...groups].map((g) => (
                    <button
                      key={g}
                      onClick={() => setSelectedGroup(g)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap ${
                        selectedGroup === g
                          ? 'bg-[#10B981] text-white'
                          : 'bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447]'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
                {canManageStudents ? (
                  <div className="flex gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setShowImport(true)}
                      className="px-4 py-2 rounded-xl border border-[#10B981] text-[#047857] dark:text-[#34D399] text-xs font-bold"
                    >
                      استيراد من Excel
                    </button>
                    <button
                      onClick={() => void openAddStudent()}
                      className="px-4 py-2 rounded-xl bg-[#10B981] text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>إضافة طالب جديد</span>
                    </button>
                  </div>
                ) : null}
              </div>

              {loadingStudents && allLoadedStudents.length === 0 ? (
                <div className="bg-white dark:bg-[#131D27] rounded-2xl border border-slate-200 dark:border-[#243447] p-5 space-y-3 animate-pulse">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="h-12 rounded-xl bg-slate-100 dark:bg-[#1B2836]" />
                  ))}
                </div>
              ) : studentsError ? (
                <div role="alert" className="p-8 text-center rounded-2xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-sm font-bold space-y-3">
                  <p>تعذر تحميل الطلاب. تحقق من الاتصال.</p>
                  <button type="button" onClick={() => void refetchStudents()} className="min-h-11 px-5 rounded-xl bg-red-600 text-white cursor-pointer">
                    إعادة المحاولة
                  </button>
                </div>
              ) : filteredStudents.length === 0 ? (
                <div className="bg-white dark:bg-[#131D27] rounded-2xl border border-slate-200 dark:border-[#243447] p-8 text-center space-y-3">
                  <div className="mx-auto w-12 h-12 rounded-2xl bg-[#ECFDF5] dark:bg-[#10B981]/15 text-[#10B981] flex items-center justify-center">
                    <Users className="w-6 h-6" />
                  </div>
                  <div className="font-black text-sm text-slate-900 dark:text-white">
                    {searchText.trim() || selectedGroup !== 'الكل'
                      ? 'لا توجد نتائج مطابقة للبحث أو المجموعة المختارة'
                      : 'لا يوجد طلاب مسجّلون بعد'}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {searchText.trim() || selectedGroup !== 'الكل'
                      ? 'جرّب تعديل كلمة البحث أو عرض كل المجموعات.'
                      : 'ابدأ بإضافة أول طالب لتوليد كود البوابة وبطاقة QR تلقائياً.'}
                  </p>
                  {searchText.trim() || selectedGroup !== 'الكل' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchText('');
                        setSelectedGroup('الكل');
                      }}
                      className="px-4 py-2 rounded-xl border border-slate-200 dark:border-[#243447] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      إعادة ضبط البحث
                    </button>
                  ) : canManageStudents ? (
                    <button
                      type="button"
                      onClick={() => void openAddStudent()}
                      className="px-5 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>إضافة أول طالب</span>
                    </button>
                  ) : null}
                </div>
              ) : (
              <>
              {/* Mobile Student Cards (no horizontal scroll) */}
              <div className="md:hidden space-y-3">
                {filteredStudents.map((stu) => (
                  <div
                    key={stu.id}
                    className="p-4 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                          {stu.fullName}
                        </div>
                        <div dir="ltr" className="text-xs text-slate-500 dark:text-slate-400 text-end mt-0.5">
                          {stu.guardianPhone || stu.phone || 'بدون هاتف'}
                        </div>
                      </div>
                      <span className="shrink-0 px-2.5 py-1 rounded-xl bg-[#ECFDF5] dark:bg-[#10B981]/15 text-[#10B981] dark:text-[#34D399] text-xs font-black">
                        {formatCurrency(stu.monthlyFee)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#1B2836] text-slate-700 dark:text-slate-300 font-bold">
                        {stu.groupName} · {stu.gradeLevel}
                      </span>
                      <span dir="ltr" className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-[#0B352A] text-[#10B981] dark:text-[#34D399] font-mono font-bold">
                        {stu.joinCode}
                      </span>
                      {stu.guardianCode ? (
                        <span dir="ltr" className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#1B2836] text-slate-600 dark:text-slate-300 font-mono">
                          {stu.guardianCode}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-[#243447] text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          if (requireFeature('qrAttendance', 'بطاقات حضور QR للطلاب', 'توليد وتحميل بطاقات QR عالية الدقة للطلاب متاح في باقة Pro وما فوق.', 'Pro')) {
                            downloadStudentQrCardPng(stu, branding);
                          }
                        }}
                        className="min-h-10 px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#1B2836] font-bold flex items-center gap-1.5"
                      >
                        {hasFeature('qrAttendance') ? (
                          <Download className="w-3.5 h-3.5" />
                        ) : (
                          <TierLockPill tier="Pro" />
                        )}
                        <span>QR</span>
                      </button>
                      {canManageStudents && (
                        <button
                          type="button"
                          onClick={() => void copyPortalLinkFor(stu)}
                          className="min-h-10 px-3 py-2 rounded-xl bg-[#06B6D4]/15 text-[#0891B2] dark:text-[#22D3EE] font-bold flex items-center gap-1.5"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>رابط البوابة</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => sendWelcome(stu, true)}
                        className="min-h-10 px-3 py-2 rounded-xl bg-[#22C55E] text-white font-bold flex items-center gap-1.5"
                      >
                        <span>واتساب ولي الأمر</span>
                        {!hasFeature('whatsappAlerts') ? <TierLockPill tier="Pro" /> : null}
                      </button>
                      <button
                        type="button"
                        onClick={() => sendWelcome(stu, false)}
                        className="min-h-10 px-3 py-2 rounded-xl bg-[#16A34A] text-white font-bold flex items-center gap-1.5"
                      >
                        <span>واتساب الطالب</span>
                        {!hasFeature('whatsappAlerts') ? <TierLockPill tier="Pro" /> : null}
                      </button>
                      {canManageStudents ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setStudentFormTarget(stu)}
                            className="min-h-10 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] font-bold"
                          >
                            تعديل
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteStudentTarget(stu)}
                            aria-label={`حذف الطالب ${stu.fullName}`}
                            className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-red-500 hover:bg-red-50 dark:hover:bg-[#3D161E] ms-auto"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop & Tablet Full Table */}
              <div className="hidden md:block bg-white dark:bg-[#131D27] rounded-2xl border border-slate-200 dark:border-[#243447] overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#243447] text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">الطالب</th>
                      <th className="py-3 px-4">المجموعة</th>
                      <th className="py-3 px-4">أكواد التفعيل</th>
                      <th className="py-3 px-4">الاشتراك</th>
                      <th className="py-3 px-4">إجراءات ومشاركة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1F2E3D]">
                    {filteredStudents.map((stu) => (
                      <tr key={stu.id}>
                        <td className="py-3 px-4">
                          <div className="font-bold text-sm">{stu.fullName}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {stu.guardianPhone || stu.phone || 'بدون هاتف'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div>{stu.groupName}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{stu.gradeLevel}</div>
                        </td>
                        <td className="py-3 px-4 font-mono">
                          <div className="text-[#10B981] dark:text-[#34D399] font-bold">
                            طالب: {stu.joinCode}
                          </div>
                          {stu.guardianCode ? (
                            <div className="text-slate-500 dark:text-slate-400">ولي أمر: {stu.guardianCode}</div>
                          ) : null}
                        </td>
                        <td className="py-3 px-4 font-bold">{formatCurrency(stu.monthlyFee)}</td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              onClick={() => {
                                if (requireFeature('qrAttendance', 'بطاقات حضور QR للطلاب', 'توليد وتحميل بطاقات QR عالية الدقة للطلاب متاح في باقة Pro وما فوق.', 'Pro')) {
                                  downloadStudentQrCardPng(stu, branding);
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-[#1B2836] font-bold flex items-center gap-1"
                              title="تحميل بطاقة QR PNG"
                            >
                              {hasFeature('qrAttendance') ? (
                                <Download className="w-3.5 h-3.5" />
                              ) : (
                                <TierLockPill tier="Pro" />
                              )}
                              <span>QR</span>
                            </button>
                            {canManageStudents && (
                              <button
                                onClick={() => void copyPortalLinkFor(stu)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#06B6D4]/15 text-[#0891B2] dark:text-[#22D3EE] font-bold flex items-center gap-1"
                                title="رابط بوابة الطالب / ولي الأمر"
                              >
                                <Link2 className="w-3.5 h-3.5" />
                                <span>نسخ رابط بوابة الطالب / ولي الأمر</span>
                              </button>
                            )}
                            <button
                              onClick={() => sendWelcome(stu, true)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#22C55E] text-white font-bold flex items-center gap-1"
                            >
                              <span>واتساب ولي الأمر</span>
                              {!hasFeature('whatsappAlerts') ? <TierLockPill tier="Pro" /> : null}
                            </button>
                            <button
                              onClick={() => sendWelcome(stu, false)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#16A34A] text-white font-bold flex items-center gap-1"
                            >
                              <span>واتساب الطالب</span>
                              {!hasFeature('whatsappAlerts') ? <TierLockPill tier="Pro" /> : null}
                            </button>
                            {canManageStudents ? (
                              <>
                                <button
                                  onClick={() => setStudentFormTarget(stu)}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#243447] font-bold"
                                >
                                  تعديل
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteStudentTarget(stu)}
                                  aria-label={`حذف الطالب ${stu.fullName}`}
                                  className="min-w-10 min-h-10 flex items-center justify-center rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-[#3D161E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
              )}

              {hasMoreStudents ? (
                <button
                  onClick={handleLoadMoreStudents}
                  className="w-full py-2.5 rounded-xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] text-xs font-bold text-[#10B981]"
                >
                  تحميل المزيد (Cursor Pagination)
                </button>
              ) : null}
            </div>
          ) : null}

          {/* TAB: ATTENDANCE */}
          {tab === 'attendance' ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedGroup}
                    onChange={(e) => setSelectedGroup(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs font-bold outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
                  >
                    <option value="الكل">كل المجموعات</option>
                    {groups.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={dateKey}
                    onChange={(e) => setDateKey(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs font-bold outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
                  />
                  <span className="px-3 py-1.5 rounded-full bg-emerald-100 dark:bg-[#0B352A] text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                    حاضر: {presentTodayCount}
                  </span>
                  <span className="px-3 py-1.5 rounded-full bg-red-100 dark:bg-[#3D161E] text-red-700 dark:text-red-300 text-xs font-bold">
                    غائب: {absentTodayCount}
                  </span>
                  <span className="px-3 py-1.5 rounded-full bg-[#ECFDF5] dark:bg-[#10B981]/15 text-[#10B981] dark:text-[#34D399] text-xs font-bold">
                    إجمالي: {filteredStudents.length}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {hasFeature('parentDailyDigest') ? (
                    <button
                      type="button"
                      onClick={() => setAddonModal('digest')}
                      className="min-h-11 px-3 py-2 rounded-xl bg-[#06B6D4]/15 text-[#0891B2] dark:text-[#22D3EE] text-xs font-bold cursor-pointer"
                    >
                      ملخص يومي لولي الأمر
                    </button>
                  ) : null}
                  {canScanQr && filteredStudents.length > 0 ? (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={async () => {
                        setBulkBusy(true);
                        try {
                          const res = await recordBulkAttendanceBatch({
                            teacherId: workspaceTeacherId,
                            students: filteredStudents,
                            dateKey,
                            status: 'PRESENT',
                            recordedByUid: profile.userId,
                            recordedByRole: isOwnerInspecting
                              ? 'PLATFORM_OWNER'
                              : isAssistant
                              ? 'ASSISTANT'
                              : 'TEACHER',
                            existingSession: attendanceSession,
                          });
                          showToast(
                            res.updated > 0
                              ? `تم تحضير ${res.updated} طالب دفعة واحدة (${res.skipped} مسجل مسبقاً)`
                              : 'جميع الطلاب المعروضين مسجّل حضورهم بالفعل'
                          );
                        } finally {
                          setBulkBusy(false);
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-[#0B352A] text-emerald-700 dark:text-emerald-300 text-xs font-bold border border-emerald-200 dark:border-emerald-800/50 disabled:opacity-50 cursor-pointer"
                    >
                      {bulkBusy ? 'جارٍ الحفظ...' : 'حضور جماعي (الكل حاضر)'}
                    </button>
                  ) : null}
                  {canScanQr ? (
                    <button
                      onClick={() => {
                        if (requireFeature('qrAttendance', 'تسجيل الحضور والانصراف بالـ QR', 'مسح كود QR بالكاميرا لتسجيل حضور وانصراف الطلاب تلقائياً متاح في باقة Pro وما فوق.', 'Pro')) {
                          setShowQrModal(true);
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl bg-[#10B981] text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      {hasFeature('qrAttendance') ? <QrCode className="w-4 h-4" /> : null}
                      <span>قراءة QR بالكاميرا</span>
                      {!hasFeature('qrAttendance') ? <TierLockPill tier="Pro" /> : null}
                    </button>
                  ) : null}
                  <button
                    onClick={async () => {
                      const rows = await studentsForExport();
                      exportXlsx(
                        `attendance_${dateKey}.xlsx`,
                        ['الطالب', 'المجموعة', 'الحالة', 'وقت الحضور', 'وقت الانصراف'],
                        rows.map((s) => {
                          const e = attendanceSession.entries[s.id];
                          return [
                            s.fullName,
                            s.groupName,
                            e?.status || 'غير مسجل',
                            e?.checkInTime || '-',
                            e?.checkOutTime || '-',
                          ];
                        })
                      );
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] text-xs font-bold flex items-center gap-1"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    <span>Excel</span>
                  </button>
                  <button
                    onClick={async () => {
                      const rows = await studentsForExport();
                      const ar: Record<string, string> = { PRESENT: 'حاضر', LATE: 'متأخر', ABSENT: 'غائب', EXCUSED: 'بعذر' };
                      printTable(
                        'كشف الحضور والغياب',
                        ['الطالب', 'المجموعة', 'الحالة', 'وقت الحضور', 'وقت الانصراف'],
                        rows.map((s) => {
                          const e = attendanceSession.entries[s.id];
                          return [s.fullName, s.groupName, e ? ar[e.status] || e.status : 'غير مسجل', e?.checkInTime || '-', e?.checkOutTime || '-'];
                        }),
                        `التاريخ: ${dateKey}`
                      );
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] text-xs font-bold flex items-center gap-1"
                  >
                    <Printer className="w-4 h-4" />
                    <span>PDF</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {filteredStudents.map((stu) => {
                  const entry = attendanceSession.entries[stu.id];
                  const sub = subsByStudentId.get(stu.id);
                  const setStatus = async (status: AttendanceStatus) => {
                    if (!canScanQr) return;
                    try {
                      await recordAttendanceEntry({
                        teacherId: workspaceTeacherId,
                        student: stu,
                        dateKey,
                        status,
                        recordedByUid: profile.userId,
                        recordedByRole: isOwnerInspecting
                          ? 'PLATFORM_OWNER'
                          : isAssistant
                          ? 'ASSISTANT'
                          : 'TEACHER',
                        existingSession: attendanceSession,
                      });
                    } catch (e) {
                      showToast(e instanceof DailyLimitError ? e.message : 'تعذر تسجيل الحضور');
                    }
                  };
                  return (
                    <div
                      key={stu.id}
                      className="p-4 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">{stu.fullName}</span>
                          <span
                            className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                              sub?.status === 'PAID'
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-[#0B352A] dark:text-emerald-300'
                                : 'bg-red-100 text-red-700 dark:bg-[#3D161E] dark:text-red-300'
                            }`}
                          >
                            {sub?.status === 'PAID' ? 'مدفوع' : 'غير مدفوع'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-400">
                          {stu.groupName}
                          {entry?.checkInTime ? ` • دخول: ${entry.checkInTime}` : ''}
                          {entry?.checkOutTime ? ` • انصراف: ${entry.checkOutTime}` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {(
                          [
                            ['PRESENT', 'حاضر'],
                            ['LATE', 'متأخر'],
                            ['ABSENT', 'غائب'],
                            ['EXCUSED', 'بعذر'],
                          ] as const
                        ).map(([st, label]) => (
                          <button
                            key={st}
                            disabled={!canScanQr}
                            onClick={() => setStatus(st)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                              entry?.status === st
                                ? st === 'ABSENT'
                                  ? 'bg-red-600 text-white'
                                  : st === 'LATE'
                                  ? 'bg-amber-500 text-white'
                                  : st === 'EXCUSED'
                                  ? 'bg-sky-600 text-white'
                                  : 'bg-[#10B981] text-white'
                                : 'bg-slate-100 dark:bg-[#1B2836] text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                        {entry?.status === 'ABSENT' ? (
                          <button
                            onClick={() => {
                              if (requireFeature('whatsappAlerts', 'تنبيهات الغياب الفورية عبر واتساب', 'إرسال تنبيه غياب تلقائي لولي الأمر بضغطة زر متاح في باقة Pro وما فوق.', 'Pro')) {
                                openWhatsApp(
                                  stu.guardianPhone || stu.phone,
                                  absenceMessage({
                                    studentName: stu.fullName,
                                    dateKey,
                                    subject: workspaceSubject,
                                    teacherName: workspaceTeacherName,
                                    code: stu.joinCode,
                                  })
                                );
                              }
                            }}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#22C55E] text-white flex items-center gap-1"
                            title="إرسال تنبيه غياب لولي الأمر عبر واتساب"
                          >
                            <span>تنبيه غياب واتساب</span>
                            {!hasFeature('whatsappAlerts') ? <TierLockPill tier="Pro" /> : null}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* TAB: SUBSCRIPTIONS */}
          {tab === 'subscriptions' && canManageSubscriptions ? (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-5 p-5 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] flex flex-col justify-between">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400">شهر المحاسبة</span>
                    <input
                      type="month"
                      value={monthKey}
                      onChange={(e) => setMonthKey(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs font-bold outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2836]">
                      <div className="text-xs text-slate-500 dark:text-slate-400">إجمالي المحصل</div>
                      <div className="text-xl font-black text-[#10B981] dark:text-[#34D399] mt-1">
                        {formatCurrency(totalCollected)}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2836]">
                      <div className="text-xs text-slate-500 dark:text-slate-400">المتأخرات</div>
                      <div className="text-xl font-black text-red-500 mt-1">
                        {formatCurrency(remainingDue)}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2 mt-4">
                    <button
                      onClick={async () => {
                        if (requireFeature('financialReports', 'التقارير المالية وتصدير البيانات', 'تصدير تقارير الاشتراكات بصيغة Excel / PDF متاح في باقة Pro وما فوق.', 'Pro')) {
                          const rows = await studentsForExport();
                          exportXlsx(
                            `subscriptions_${monthKey}.xlsx`,
                            ['الطالب', 'المجموعة', 'المطلوب', 'المدفوع', 'الحالة'],
                            rows.map((s) => {
                              const sub = subsByStudentId.get(s.id);
                              return [
                                s.fullName,
                                s.groupName,
                                s.monthlyFee,
                                sub?.paidAmount || 0,
                                sub?.status || 'UNPAID',
                              ];
                            })
                          );
                        }
                      }}
                      className="flex-1 py-2 rounded-xl border border-slate-200 dark:border-[#243447] text-xs font-bold flex items-center justify-center gap-1"
                    >
                      <span>تصدير Excel</span>
                      {!hasFeature('financialReports') ? <TierLockPill tier="Pro" /> : null}
                    </button>
                    <button
                      onClick={async () => {
                        if (requireFeature('financialReports', 'طباعة وتصدير التقارير المالية PDF', 'تصدير وطباعة تقارير الاشتراكات متاح في باقة Pro وما فوق.', 'Pro')) {
                          const rows = await studentsForExport();
                          const ar: Record<string, string> = { PAID: 'مدفوع', PARTIAL: 'مدفوع جزئيًا', UNPAID: 'غير مدفوع' };
                          printTable(
                            'تقرير الاشتراكات',
                            ['الطالب', 'المجموعة', 'المطلوب', 'المدفوع', 'الحالة'],
                            rows.map((s) => {
                              const sub = subsByStudentId.get(s.id);
                              return [s.fullName, s.groupName, s.monthlyFee, sub?.paidAmount || 0, ar[sub?.status || 'UNPAID'] || 'غير مدفوع'];
                            }),
                            `الشهر: ${monthKey}`
                          );
                        }
                      }}
                      className="flex-1 py-2 rounded-xl border border-slate-200 dark:border-[#243447] text-xs font-bold flex items-center justify-center gap-1"
                    >
                      <span>طباعة / PDF</span>
                      {!hasFeature('financialReports') ? <TierLockPill tier="Pro" /> : null}
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7 p-5 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#10B981]/40 flex items-center justify-around">
                  <div className="w-40 h-40">
                    <Suspense fallback={null}>
                      <CollectionPie totalCollected={totalCollected} remainingDue={remainingDue} isDark={isDark} />
                    </Suspense>
                  </div>
                  <div className="text-center">
                    <div className="text-3xl font-black text-[#10B981] dark:text-[#34D399]">
                      {collectionPct}%
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">نسبة تحصيل شهر {monthKey}</div>
                  </div>
                </div>
              </div>

              {loadingStudents || loadingSubs ? (
                <div className="space-y-2.5 animate-pulse">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="h-20 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447]"
                    />
                  ))}
                </div>
              ) : filteredStudents.length === 0 ? (
                <div className="p-8 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] text-center space-y-3">
                  <div className="mx-auto w-12 h-12 rounded-2xl bg-[#ECFDF5] dark:bg-[#10B981]/15 text-[#10B981] flex items-center justify-center">
                    <CreditCard className="w-6 h-6" />
                  </div>
                  <div className="font-black text-sm text-slate-900 dark:text-white">
                    {searchText.trim() || selectedGroup !== 'الكل'
                      ? 'لا توجد اشتراكات مطابقة للبحث'
                      : 'لا يوجد طلاب لعرض اشتراكاتهم بعد'}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {searchText.trim() || selectedGroup !== 'الكل'
                      ? 'جرّب تغيير البحث أو المجموعة لعرض الطلاب.'
                      : 'أضف طلابك أولاً لتبدأ تسجيل الاشتراكات الشهرية ومتابعة المتأخرات.'}
                  </p>
                  {canManageStudents && !searchText.trim() && selectedGroup === 'الكل' ? (
                    <button
                      type="button"
                      onClick={() => void openAddStudent()}
                      className="px-5 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>إضافة طالب جديد</span>
                    </button>
                  ) : null}
                </div>
              ) : (
              <div className="space-y-2.5">
                {filteredStudents.map((stu) => {
                  const sub = subsByStudentId.get(stu.id) || null;
                  const paid = sub?.paidAmount || 0;
                  const due = Math.max(0, stu.monthlyFee - paid);
                  const isPaid = sub?.status === 'PAID';

                  return (
                    <div
                      key={stu.id}
                      className="p-4 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">{stu.fullName}</span>
                          <span
                            className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold ${
                              isPaid
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-[#0B352A] dark:text-emerald-300'
                                : 'bg-red-100 text-red-700 dark:bg-[#3D161E] dark:text-red-300'
                            }`}
                          >
                            {isPaid ? 'مدفوع' : due > 0 ? `متبقي ${formatCurrency(due)}` : 'غير مدفوع'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {stu.groupName} • المطلوب: {formatCurrency(stu.monthlyFee)} • المدفوع:{' '}
                          {formatCurrency(paid)}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {!isPaid ? (
                          <button
                            onClick={() => {
                              if (requireFeature('whatsappAlerts', 'تذكير السداد عبر واتساب', 'إرسال تذكيرات السداد لولي الأمر عبر واتساب متاح في باقة Pro وما فوق.', 'Pro')) {
                                openWhatsApp(
                                  stu.guardianPhone || stu.phone,
                                  paymentReminderMessage({ studentName: stu.fullName, monthKey, amount: due, code: stu.joinCode })
                                );
                              }
                            }}
                            className="px-3 py-2 rounded-xl bg-[#22C55E] text-white text-xs font-bold flex items-center gap-1"
                          >
                            <span>تذكير واتساب</span>
                            {!hasFeature('whatsappAlerts') ? <TierLockPill tier="Pro" /> : null}
                          </button>
                        ) : (
                          <button
                            onClick={() => {
                              if (requireFeature('whatsappAlerts', 'إرسال إيصال الدفع عبر واتساب', 'إرسال إيصال الدفع الإلكتروني لولي الأمر عبر واتساب متاح في باقة Pro وما فوق.', 'Pro')) {
                                openWhatsApp(
                                  stu.guardianPhone || stu.phone,
                                  paymentReceiptMessage({ studentName: stu.fullName, monthKey, code: stu.joinCode })
                                );
                              }
                            }}
                            className="px-3 py-2 rounded-xl bg-[#22C55E] text-white text-xs font-bold flex items-center gap-1"
                          >
                            <span>إيصال واتساب</span>
                            {!hasFeature('whatsappAlerts') ? <TierLockPill tier="Pro" /> : null}
                          </button>
                        )}
                        <button
                          onClick={() => setPaymentTarget({ student: stu, sub })}
                          className="px-3.5 py-2 rounded-xl bg-[#10B981] text-white text-xs font-bold"
                        >
                          {isPaid ? 'تعديل الدفع' : 'تسجيل الدفع'}
                        </button>
                      </div>
                    </div>
                  );
                })}
                {hasMoreSubs ? (
                  <button
                    type="button"
                    onClick={async () => {
                      if (!subsCursor) return;
                      const page = await fetchMonthSubscriptionsPage(workspaceTeacherId, monthKey, subsCursor, 25);
                      setExtraSubs((prev) => [...prev, ...page.items]);
                      setSubsCursor(page.lastVisible);
                      setHasMoreSubs(page.hasMore);
                    }}
                    className="w-full py-2.5 rounded-xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] text-xs font-bold text-[#10B981] cursor-pointer"
                  >
                    تحميل المزيد من سجلات الشهر
                  </button>
                ) : null}
              </div>
              )}
            </div>
          ) : null}

          {/* TAB: ASSISTANTS */}
          {tab === 'assistants' && canManageAssistants ? (
            <AssistantsSection
              teacherId={workspaceTeacherId}
              teacherName={workspaceTeacherName}
              staff={assistantsData?.staff || []}
              invites={assistantsData?.invites || []}
              onChanged={() => {
                void qc.invalidateQueries({ queryKey: ['ws-assistants'] });
                void planUsage.invalidate();
              }}
              onToast={showToast}
              maxAssistants={planUsage.usage?.maxAssistants ?? 0}
              usedAssistants={planUsage.usage?.assistants ?? null}
              planName={planUsage.usage?.planName ?? ''}
              checkCapacity={async () => {
                if (isOwnerInspecting) return true;
                const u = await planUsage.fresh();
                if (u.assistants !== null && isAtLimit(u.assistants, u.maxAssistants)) {
                  setUpgradeReason({ kind: 'assistants', max: u.maxAssistants });
                  return false;
                }
                return true;
              }}
            />
          ) : null}

          {/* TAB: ANNOUNCEMENTS */}
          {tab === 'announcements' && canSendGroupMessages ? (
            <AnnouncementsSection
              teacherId={workspaceTeacherId}
              senderUid={profile.userId}
              senderName={profile.displayName}
              senderRole={isOwnerInspecting ? 'PLATFORM_OWNER' : isAssistant ? 'ASSISTANT' : 'TEACHER'}
              groups={groups}
              students={allLoadedStudents}
              announcements={announcements}
              hasMore={hasMoreAnn}
              onLoadMore={async () => {
                if (!annCursor) return;
                const page = await fetchAnnouncementsPage(workspaceTeacherId, annCursor, 25);
                setExtraAnnouncements((prev) => [...prev, ...page.items]);
                setAnnCursor(page.lastVisible);
                setHasMoreAnn(page.hasMore);
              }}
              onSent={() => {
                qc.invalidateQueries({ queryKey: ['ws-announcements'] });
                showToast('تم إرسال الإعلان للطلاب وأولياء الأمور');
              }}
            />
          ) : null}

          {/* TAB: ACADEMICS */}
          {tab === 'academics' ? (
            <AcademicsSection
              teacherId={workspaceTeacherId}
              students={allLoadedStudents}
              exams={exams}
              schedules={schedules}
              materials={materials}
              canEdit={canManageStudents}
              examsEnabled={hasFeature('examsModule')}
              whatsappEnabled={hasFeature('whatsappAlerts')}
              hasMoreExams={hasMoreExams}
              onLoadMoreExams={async () => {
                if (!examsCursor) return;
                const page = await fetchExamsPage(workspaceTeacherId, examsCursor, 25);
                setExtraExams((prev) => [...prev, ...page.items]);
                setExamsCursor(page.lastVisible);
                setHasMoreExams(page.hasMore);
              }}
              onLockedExams={() =>
                requireFeature(
                  'examsModule',
                  'نظام الامتحانات ورصد الدرجات',
                  'إدارة الامتحانات ورصد درجات الطلاب ومشاركتها مع أولياء الأمور متاح في باقة Plus وما فوق.',
                  'Plus'
                )
              }
              onLockedWhatsapp={() =>
                requireFeature(
                  'whatsappAlerts',
                  'إرسال نتيجة الامتحان عبر واتساب',
                  'مشاركة نتائج الامتحانات مع أولياء الأمور عبر واتساب متاح في باقة Pro وما فوق.',
                  'Pro'
                )
              }
              onRefresh={() => qc.invalidateQueries({ queryKey: ['ws-exams'] })}
            />
          ) : null}

          {/* TAB: FINANCE (Teacher/Owner ONLY) */}
          {tab === 'finance' && canViewFinance ? (
            hasFeature('financialReports') ? (
              <FinanceSection
                teacherId={workspaceTeacherId}
                monthKey={monthKey}
                totalCollected={totalCollected}
                expenses={expenses}
                hasMore={hasMoreExp}
                onLoadMore={async () => {
                  if (!expCursor) return;
                  const page = await fetchTeacherExpensesPage(workspaceTeacherId, monthKey, expCursor, 25);
                  setExtraExpenses((prev) => [...prev, ...page.items]);
                  setExpCursor(page.lastVisible);
                  setHasMoreExp(page.hasMore);
                }}
                onRefresh={() => qc.invalidateQueries({ queryKey: ['ws-expenses'] })}
              />
            ) : (
              <div className="p-8 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] text-center space-y-3">
                <div className="flex justify-center">
                  <FeatureLockBadge tier="Pro / Plus" />
                </div>
                <h3 className="font-black text-base">المصروفات والتقارير المالية</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  إدارة المصروفات التشغيلية وحساب صافي الربح متاحة بدءاً من باقة Pro.
                </p>
                <button
                  onClick={() => setTab('myplan')}
                  className="px-5 py-2.5 rounded-xl bg-[#10B981] text-white text-xs font-bold"
                >
                  ترقية الباقة الآن
                </button>
              </div>
            )
          ) : null}

          {tab === 'myplan' && !isAssistant && !isOwnerInspecting && hasFeature('customBranding') ? (
            <div className="mb-4 p-4 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3 min-w-0">
                <img src={centerLogo} alt="" className="w-11 h-11 rounded-xl object-contain bg-slate-50 dark:bg-[#0D1318]" />
                <div className="min-w-0">
                  <div className="font-black text-sm truncate">هوية المركز: {centerTitle}</div>
                  <div className="text-[11px] text-slate-500">الشعار واسم المركز يظهران في القوائم وكروت الطلاب</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAddonModal('branding')}
                className="min-h-11 px-4 py-2 rounded-xl bg-[#10B981] text-white text-xs font-black cursor-pointer"
              >
                تخصيص الشعار والاسم
              </button>
            </div>
          ) : null}
          {tab === 'myplan' && !isAssistant && !isOwnerInspecting ? (
            <MyPlanSection
              teacherId={workspaceTeacherId}
              teacherName={workspaceTeacherName}
              workspaceCode={profile.workspaceCode || ''}
              usage={planUsage.usage}
              onSubmitted={() => showToast('تم إرسال طلب الترقية، سيتم مراجعته قريباً')}
            />
          ) : null}

          {/* Question bank + smart exams (aiQuestionBank add-on) live inside "الامتحانات والأداء" */}
          {tab === 'academics' && hasFeature('aiQuestionBank') ? (
            <div className="mt-6 space-y-4">
              <button
                type="button"
                aria-expanded={qbOpen}
                onClick={() => setQbOpen((v) => !v)}
                className="w-full min-h-12 px-4 py-3 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] flex items-center justify-between gap-3 cursor-pointer"
              >
                <span className="font-black text-base">بنك الأسئلة والامتحانات الذكي</span>
                <span className="text-xs font-bold text-[#0891B2] dark:text-[#22D3EE]">{qbOpen ? 'إخفاء' : 'فتح'}</span>
              </button>
              {qbOpen ? (
              <Suspense fallback={null}>
                <QuestionBankSection
                  teacherId={workspaceTeacherId}
                  teacherName={workspaceTeacherName}
                  subject={workspaceSubject || ''}
                  groups={groups.filter((g) => g !== 'الكل')}
                  centerName={branding?.centerName}
                  centerLogo={branding?.logoDataUrl}
                  canWrite={!isAssistant || canManageStudents || canSendGroupMessages}
                  onToast={showToast}
                />
              </Suspense>
              ) : null}
            </div>
          ) : null}

          {/* TAB: SUPPORT */}
          {tab === 'support' && !isOwnerInspecting ? (
            <SupportSection
              profile={profile}
              userEmail={userEmail}
              teacherId={workspaceTeacherId}
              teacherName={workspaceTeacherName}
              tickets={myTickets}
              onCreated={() => {
                qc.invalidateQueries({ queryKey: ['ws-my-tickets'] });
                showToast('تم إرسال تذكرة الدعم الفني');
              }}
            />
          ) : null}
        </main>

        {/* Mobile bottom navigation */}
        {(() => {
          const visible = navItems.filter((n) => n.visible);
          const SHORT: Partial<Record<PortalTab, string>> = {
            dashboard: 'الرئيسية',
            students: 'الطلاب',
            attendance: 'الحضور',
            subscriptions: 'الاشتراكات',
            assistants: 'المساعدين',
            announcements: 'الرسائل',
            academics: 'الامتحانات',
            finance: 'الأرباح',
            support: 'الدعم',
          };
          const needsMore = visible.length > 5;
          const primary = needsMore ? visible.slice(0, 4) : visible;
          const rest = needsMore ? visible.slice(4) : [];
          const restActive = rest.some((n) => n.id === tab);
          const goTab = (id: PortalTab) => {
            setTab(id);
            setMoreOpen(false);
          };
          return (
            <>
              {moreOpen ? (
                <div className="no-print md:hidden fixed inset-0 z-40 bg-black/50" onClick={() => setMoreOpen(false)}>
                  <div
                    className="absolute bottom-0 inset-x-0 bg-white dark:bg-[#131D27] rounded-t-3xl p-5 pb-8 space-y-4 border-t border-slate-200 dark:border-[#243447]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <img src={centerLogo} alt="" className="w-9 h-9 rounded-xl object-contain" />
                        <div>
                          <div className="font-black text-sm">{withTitle(workspaceTeacherName)}</div>
                          <div className="text-[11px] text-slate-500">{workspaceSubject || branding?.centerName || 'منصة NexoraEDU'}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMoreOpen(false)}
                        aria-label="إغلاق القائمة"
                        className="min-w-10 min-h-10 flex items-center justify-center rounded-xl bg-slate-100 dark:bg-[#1B2836] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
                      >
                        <CloseIcon className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      {rest.map((item) => (
                        <button
                          key={item.id}
                          onClick={() => {
                            if (item.lockedLimitKind === 'assistants') {
                              setUpgradeReason({ kind: 'assistants', max: 0 });
                              setMoreOpen(false);
                              return;
                            }
                            if (
                              item.lockMeta &&
                              !requireFeature(
                                item.lockMeta.key,
                                item.lockMeta.title,
                                item.lockMeta.desc,
                                item.lockMeta.tier
                              )
                            ) {
                              setMoreOpen(false);
                              return;
                            }
                            goTab(item.id);
                          }}
                          className={`relative flex flex-col items-center gap-2 py-4 rounded-2xl text-[11px] font-bold ${
                            tab === item.id
                              ? 'bg-[#ECFDF5] text-[#10B981] dark:bg-[#10B981]/15 dark:text-[#34D399]'
                              : 'bg-slate-50 dark:bg-[#1B2836] text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {item.lockedTier ? (
                            <span className="absolute top-2 end-2">
                              <TierLockPill tier={item.lockedTier} />
                            </span>
                          ) : null}
                          <span className="[&>svg]:w-6 [&>svg]:h-6">{item.icon}</span>
                          <span className="text-center leading-tight px-1">{item.label}</span>
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={onLogout}
                      className="w-full py-3 rounded-2xl bg-red-50 dark:bg-[#3D161E] text-red-600 dark:text-red-300 text-xs font-bold flex items-center justify-center gap-2"
                    >
                      <LogOut className="w-4 h-4" />
                      تسجيل الخروج
                    </button>
                  </div>
                </div>
              ) : null}

              <nav className="no-print md:hidden fixed bottom-3 inset-x-3 z-30 rounded-full glass-strong px-2 py-1.5 flex items-center justify-around gap-1">
                {primary.slice(0, 2).map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => goTab(item.id)}
                      className={`flex-1 flex flex-col items-center gap-0.5 py-1.5 rounded-full text-[10px] font-bold transition cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      <span className="[&>svg]:w-5 [&>svg]:h-5">{item.icon}</span>
                      <span>{SHORT[item.id] ?? item.label}</span>
                    </button>
                  );
                })}
                {canScanQr ? (
                  <button
                    type="button"
                    aria-label="مسح QR"
                    onClick={() => {
                      if (requireFeature('qrAttendance', 'تسجيل الحضور والانصراف بالـ QR', 'مسح كود QR بالكاميرا لتسجيل حضور وانصراف الطلاب تلقائياً متاح في باقة Pro وما فوق.', 'Pro')) {
                        setShowQrModal(true);
                      }
                    }}
                    className="accent-btn w-13 h-13 -mt-6 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition active:scale-95"
                  >
                    <QrCode className="w-6 h-6" />
                  </button>
                ) : null}
                {primary.slice(2, 3).map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => goTab(item.id)}
                      className={`flex-1 flex flex-col items-center gap-0.5 py-1.5 rounded-full text-[10px] font-bold transition cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      <span className="[&>svg]:w-5 [&>svg]:h-5">{item.icon}</span>
                      <span>{SHORT[item.id] ?? item.label}</span>
                    </button>
                  );
                })}
                {needsMore ? (
                  <button
                    onClick={() => setMoreOpen(true)}
                    className={`flex-1 flex flex-col items-center gap-0.5 py-1.5 rounded-full text-[10px] font-bold transition cursor-pointer ${
                      restActive
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <LayoutGrid className="w-5 h-5" />
                    <span>المزيد</span>
                  </button>
                ) : null}
              </nav>
            </>
          );
        })()}
      </div>

      {/* Modals */}
      {showQrModal ? (
        <Suspense fallback={null}>
        <QrScannerModal
          workspaceTeacherId={workspaceTeacherId}
          onScanSuccess={handleQrScan}
          onClose={() => setShowQrModal(false)}
        />
        </Suspense>
      ) : null}

      {showImport ? <StudentImportModal onImport={importStudents} onClose={() => setShowImport(false)} /> : null}

      {studentFormTarget !== undefined ? (
        <StudentFormModal
          initialStudent={studentFormTarget}
          onSave={async (data) => {
            if (!studentFormTarget && !isOwnerInspecting) {
              const u = await planUsage.fresh();
              if (isAtLimit(u.students, u.maxStudents)) {
                setStudentFormTarget(undefined);
                setUpgradeReason({ kind: 'students', max: u.maxStudents });
                return;
              }
            }
            const nextGroups = new Set(groups);
            if (data.groupName.trim()) nextGroups.add(data.groupName.trim());
            const saved = await createOrUpdateStudent({
              teacherId: workspaceTeacherId,
              teacherName: workspaceTeacherName,
              subject: workspaceSubject || undefined,
              cryptoKey,
              existing: studentFormTarget,
              ...data,
              nextGroupsCount: nextGroups.size,
              onCreated: (s) => {
                setReadySent({ guardian: false, student: false });
                setReadyStudent(s);
              },
            });
            if (!saved) {
              showToast('لا توجد تغييرات لحفظها');
              return;
            }
            await Promise.all([
              qc.invalidateQueries({ queryKey: ['ws-students-p1'] }),
              qc.invalidateQueries({ queryKey: ['ws-summary'] }),
              qc.invalidateQueries({ queryKey: ['ws-agg'] }),
              qc.invalidateQueries({ queryKey: ['dash-students'] }),
              qc.invalidateQueries({ queryKey: ['dash-subs'] }),
              planUsage.invalidate(),
            ]);
            showToast(studentFormTarget ? 'تم تحديث بيانات الطالب' : 'تمت إضافة الطالب وتوليد الأكواد');
          }}
          onClose={() => setStudentFormTarget(undefined)}
        />
      ) : null}

      {addonModal === 'branding' && hasFeature('customBranding') ? (
        <BrandingSettingsModal
          workspaceCode={planUsage.usage?.workspaceCode ?? null}
          current={planUsage.usage?.branding ?? null}
          readOnly={isAssistant || isOwnerInspecting}
          onSaved={() => {
            void planUsage.invalidate();
            showToast('تم حفظ هوية السنتر');
          }}
          onClose={() => setAddonModal(null)}
        />
      ) : null}
      {addonModal === 'digest' && hasFeature('parentDailyDigest') ? (
        <ParentDailyDigestModal
          teacherId={workspaceTeacherId}
          teacherName={workspaceTeacherName}
          centerName={branding?.centerName}
          cryptoKey={cryptoKey}
          canSend={!isAssistant || canSendGroupMessages}
          onClose={() => setAddonModal(null)}
          onToast={showToast}
        />
      ) : null}

      {readyStudent ? (
        <StudentReadySheet
          student={readyStudent}
          sent={readySent}
          onSend={(forGuardian) => sendWelcome(readyStudent, forGuardian)}
          onDownloadQr={() => {
            if (requireFeature('qrAttendance', 'بطاقات حضور QR للطلاب', 'توليد وتحميل بطاقات QR عالية الدقة للطلاب متاح في باقة Pro وما فوق.', 'Pro')) {
              void downloadStudentQrCardPng(readyStudent, branding);
            }
          }}
          onCopyLink={() => void copyPortalLinkFor(readyStudent)}
          onAddAnother={() => {
            setReadyStudent(null);
            void openAddStudent();
          }}
          onClose={() => setReadyStudent(null)}
        />
      ) : null}

      {upgradeReason ? (
        <UpgradeModal
          reason={upgradeReason}
          canUpgrade={!isAssistant && !isOwnerInspecting}
          onUpgrade={() => {
            setUpgradeReason(null);
            setTab('myplan');
          }}
          onClose={() => setUpgradeReason(null)}
        />
      ) : null}

      {paymentTarget ? (
        <PaymentModal
          student={paymentTarget.student}
          existing={paymentTarget.sub}
          monthKey={monthKey}
          onSave={async (paidAmount, method, notes) => {
            const saved = await saveSubscriptionPayment({
              teacherId: workspaceTeacherId,
              student: paymentTarget.student,
              monthKey,
              paidAmount,
              method,
              notes,
              existing: paymentTarget.sub,
            });
            if (!saved) {
              showToast('لم تتغير بيانات الدفع');
              return;
            }
            await Promise.all([
              qc.invalidateQueries({ queryKey: ['ws-subs'] }),
              qc.invalidateQueries({ queryKey: ['ws-summary'] }),
              qc.invalidateQueries({ queryKey: ['ws-agg'] }),
              qc.invalidateQueries({ queryKey: ['dash-students'] }),
              qc.invalidateQueries({ queryKey: ['dash-subs'] }),
            ]);
            showToast('تم حفظ الدفع بنجاح');
          }}
          onClose={() => setPaymentTarget(null)}
        />
      ) : null}

      {deleteStudentTarget ? (
        <ConfirmDialog
          title="تأكيد حذف الطالب"
          message={`هل تريد حذف / أرشفة سجل الطالب "${deleteStudentTarget.fullName}"؟ يمكنك التواصل مع الدعم إذا احتجت لاسترجاعه لاحقاً.`}
          confirmLabel="حذف الطالب"
          tone="danger"
          busy={deletingStudent}
          onConfirm={async () => {
            setDeletingStudent(true);
            try {
              await deleteStudentRecord(deleteStudentTarget);
              await Promise.all([
                qc.invalidateQueries({ queryKey: ['ws-students-p1'] }),
                qc.invalidateQueries({ queryKey: ['ws-summary'] }),
                qc.invalidateQueries({ queryKey: ['ws-agg'] }),
                qc.invalidateQueries({ queryKey: ['dash-students'] }),
                qc.invalidateQueries({ queryKey: ['dash-subs'] }),
              ]);
              void planUsage.invalidate();
              setDeleteStudentTarget(null);
              showToast('تم حذف الطالب');
            } catch (err) {
              showToast(userMessage(err, 'تعذر حذف الطالب'));
            } finally {
              setDeletingStudent(false);
            }
          }}
          onClose={() => setDeleteStudentTarget(null)}
        />
      ) : null}
    </div>
  );
}

function KpiCard({
  title,
  value,
  sub,
  accent,
}: {
  title: string;
  value: string;
  sub?: string;
  accent: 'teal' | 'emerald' | 'cyan' | 'amber';
}) {
  const borderCls =
    accent === 'teal'
      ? 'dark:border-[#10B981]/50'
      : accent === 'emerald'
      ? 'dark:border-emerald-500/40'
      : accent === 'cyan'
      ? 'dark:border-cyan-500/40'
      : 'dark:border-amber-500/40';
  return (
    <div
      className={`p-5 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 ${borderCls} shadow-sm`}
    >
      <div className="text-xs text-slate-500 dark:text-slate-400">{title}</div>
      <div className="text-2xl font-black mt-1 text-slate-900 dark:text-white">{value}</div>
      {sub ? <div className="text-xs text-[#10B981] dark:text-[#34D399] mt-1">{sub}</div> : null}
    </div>
  );
}

function AssistantsSection({
  teacherId,
  teacherName,
  staff,
  invites,
  onChanged,
  onToast,
  maxAssistants,
  usedAssistants,
  planName,
  checkCapacity,
}: {
  maxAssistants: number;
  usedAssistants: number | null;
  planName: string;
  checkCapacity: () => Promise<boolean>;
  teacherId: string;
  teacherName: string;
  staff: StaffAccess[];
  invites: { id: string; assistantName: string; assistantCode: string; claimedByUid?: string | null; assistantPhone?: string | null }[];
  onChanged: () => void;
  onToast: (m: string) => void;
}) {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [tempPassword, setTempPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [phone, setPhone] = useState('');
  const [pQr, setPQr] = useState(true);
  const [pStu, setPStu] = useState(true);
  const [pSub, setPSub] = useState(false);
  const [pMsg, setPMsg] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdInfo, setCreatedInfo] = useState<{
    username: string;
    email: string;
    tempPassword: string;
    phone?: string;
  } | null>(null);

  const blocked = isAtLimit(usedAssistants, maxAssistants);

  const generateTempPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 4; i++) {
      suffix += chars[Math.floor(Math.random() * chars.length)];
    }
    setTempPassword(`Nxr@${suffix}`);
    setShowPw(true);
    setFormError(null);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    if (!username.trim()) {
      setFormError('يرجى إدخال اسم المستخدم للمساعد.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFormError('يرجى إدخال بريد إلكتروني صحيح للمساعد.');
      return;
    }
    if (tempPassword.length < 6) {
      setFormError('كلمة المرور المؤقتة يجب أن تكون 6 أحرف على الأقل.');
      return;
    }
    if (!(await checkCapacity())) return;

    setSubmitting(true);
    try {
      const res = await createAssistantAccount({
        teacherId,
        teacherName,
        assistantUsername: username,
        assistantEmail: email,
        tempPassword,
        assistantPhone: phone,
        canScanQr: pQr,
        canManageStudents: pStu,
        canManageSubscriptions: pSub,
        canSendGroupMessages: pMsg,
      });
      setCreatedInfo({
        username: res.username,
        email: res.email,
        tempPassword,
        phone: phone.trim() || undefined,
      });
      setUsername('');
      setEmail('');
      setTempPassword('');
      setPhone('');
      onChanged();
      onToast(`تم إنشاء حساب المساعد (${res.username}) بنجاح`);
    } catch (err) {
      setFormError(userMessage(err, 'تعذر إنشاء حساب المساعد'));
    } finally {
      setSubmitting(false);
    }
  };

  const shareText = (info: NonNullable<typeof createdInfo>) =>
    `مرحباً ${info.username}، تم إنشاء حسابك كمساعد للأستاذ ${teacherName} على منصة NexoraEDU:\n` +
    `• رابط الدخول: https://nexora-edu-app.web.app\n` +
    `• البريد الإلكتروني: ${info.email}\n` +
    `• كلمة المرور المؤقتة: ${info.tempPassword}\n` +
    `ملاحظة: عند أول تسجيل دخول سيُطلب منك إجبارياً تعيين كلمة مرور جديدة.`;

  const copyCredentials = async () => {
    if (!createdInfo) return;
    try {
      await navigator.clipboard.writeText(shareText(createdInfo));
      onToast('تم نسخ بيانات دخول المساعد');
    } catch {
      onToast('تعذر النسخ التلقائي، يمكنك نسخ البيانات يدوياً.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-5 space-y-4">
        <form
          noValidate
          onSubmit={handleCreate}
          className="p-5 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] space-y-3"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#10B981]" />
            <h3 className="font-bold text-sm">إضافة مساعد جديد</h3>
          </div>
          {blocked ? (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-[#3B2B0C] text-amber-800 dark:text-amber-200 text-[11px] leading-relaxed">
              {maxAssistants === 0
                ? `باقتك الحالية (${planName}) لا تتضمن مساعدين — إضافة المساعدين تبدأ من باقة Pro.`
                : `وصلت للحد الأقصى للمساعدين في باقتك (${maxAssistants.toLocaleString('ar-EG')}). قم بالترقية لإضافة المزيد.`}
            </div>
          ) : null}
          {formError ? (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-200 text-xs">
              {formError}
            </div>
          ) : null}

          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              اسم المستخدم (Username)
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setFormError(null);
              }}
              placeholder="مثال: أحمد محمود"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              البريد الإلكتروني للمساعد
            </label>
            <input
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setFormError(null);
              }}
              placeholder="assistant@example.com"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs text-left outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                كلمة المرور المؤقتة (يُجبر المساعد على تغييرها)
              </label>
              <button
                type="button"
                onClick={generateTempPassword}
                className="text-[11px] font-bold text-[#10B981] hover:underline cursor-pointer"
              >
                توليد تلقائي
              </button>
            </div>
            <div className="relative">
              <input
                type={showPw ? 'text' : 'password'}
                dir="ltr"
                value={tempPassword}
                onChange={(e) => {
                  setTempPassword(e.target.value);
                  setFormError(null);
                }}
                placeholder={'‏6 أحرف على الأقل'}
                className="w-full pe-10 ps-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs text-left outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-9 min-h-9 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-700 dark:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
                title={showPw ? 'إخفاء' : 'إظهار'}
              >
                {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              رقم واتساب (اختياري)
            </label>
            <input
              type="tel"
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="01XXXXXXXXX"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs text-right outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
            />
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2836] border border-slate-200 dark:border-[#243447] space-y-2 text-xs">
            <div className="font-bold text-[11px] text-slate-600 dark:text-slate-300">
              صلاحيات المساعد
            </div>
            {[
              ['مسح QR وتسجيل الحضور', pQr, setPQr],
              ['إدارة الطلاب', pStu, setPStu],
              ['تحصيل الاشتراكات', pSub, setPSub],
              ['إرسال رسائل للمجموعات', pMsg, setPMsg],
            ].map(([label, val, setter]) => (
              <label key={label as string} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={val as boolean}
                  onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                />
                <span>{label as string}</span>
              </label>
            ))}
          </div>

          <button
            type="submit"
            disabled={blocked || submitting}
            className="w-full py-2.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {submitting ? 'جارٍ إنشاء الحساب...' : 'إنشاء حساب المساعد'}
          </button>
        </form>

        {createdInfo ? (
          <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-[#0B352A] border border-emerald-200 dark:border-emerald-800/50 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 font-bold text-emerald-900 dark:text-emerald-200">
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>تم إنشاء حساب المساعد بنجاح</span>
            </div>
            <div className="space-y-1 text-emerald-800 dark:text-emerald-100">
              <div>
                اسم المستخدم: <span className="font-bold">{createdInfo.username}</span>
              </div>
              <div dir="ltr" className="text-right">
                البريد: <span className="font-mono font-bold">{createdInfo.email}</span>
              </div>
              <div dir="ltr" className="text-right">
                كلمة المرور المؤقتة:{' '}
                <span className="font-mono font-bold bg-white/70 dark:bg-black/20 px-1.5 py-0.5 rounded">
                  {createdInfo.tempPassword}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
              عند أول دخول للمساعد سيُطلب منه إجبارياً تعيين كلمة مرور جديدة.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={copyCredentials}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#131D27] border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>نسخ بيانات الدخول</span>
              </button>
              <button
                type="button"
                onClick={() => openWhatsApp(createdInfo.phone, shareText(createdInfo))}
                className="px-3 py-1.5 rounded-xl bg-[#22C55E] text-white font-bold cursor-pointer"
              >
                إرسال عبر واتساب
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <div className="lg:col-span-7 space-y-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="font-bold text-sm">المساعدون وصلاحياتهم</h3>
          <span className="text-[11px] text-slate-400">
            اضغط على أي صلاحية لتفعيلها أو إيقافها فوراً
          </span>
        </div>

        {staff.length === 0 ? (
          <div className="p-8 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] text-center text-xs text-slate-400">
            لا يوجد مساعدون مسجّلون بعد. أضف أول مساعد من النموذج الجانبي.
          </div>
        ) : null}

        {staff.map((st) => (
          <div
            key={st.assistantUid}
            className="p-4 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-bold text-sm">
                  {st.assistantUsername || st.assistantName}
                </div>
                {st.assistantEmail ? (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono" dir="ltr">
                    {st.assistantEmail}
                  </div>
                ) : null}
                {st.assistantPhone ? (
                  <div className="text-[11px] text-slate-400 mt-0.5">{st.assistantPhone}</div>
                ) : null}
              </div>
              <button
                type="button"
                onClick={async () => {
                  await updateStaffPermissions(st.assistantUid, { active: !st.active });
                  onChanged();
                  onToast(st.active ? 'تم إيقاف حساب المساعد' : 'تم تفعيل حساب المساعد');
                }}
                className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer ${
                  st.active
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-[#0B352A] dark:text-emerald-300'
                    : 'bg-red-100 text-red-700 dark:bg-[#3D161E] dark:text-red-300'
                }`}
              >
                {st.active ? 'نشط' : 'موقوف'}
              </button>
            </div>
            <div className="pt-2 border-t border-slate-100 dark:border-[#243447]">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-2">
                الصلاحيات
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                {(
                  [
                    ['canScanQr', 'مسح QR والحضور'],
                    ['canManageStudents', 'إدارة الطلاب'],
                    ['canManageSubscriptions', 'تحصيل الاشتراكات'],
                    ['canSendGroupMessages', 'رسائل المجموعات'],
                  ] as const
                ).map(([field, label]) => (
                  <button
                    key={field}
                    type="button"
                    onClick={async () => {
                      await updateStaffPermissions(st.assistantUid, { [field]: !st[field] });
                      onChanged();
                      onToast('تم تحديث صلاحيات المساعد');
                    }}
                    className={`px-3 py-1.5 rounded-xl font-bold transition cursor-pointer ${
                      st[field]
                        ? 'bg-[#10B981] text-white'
                        : 'bg-slate-100 dark:bg-[#1B2836] text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ))}

        {invites
          .filter((i) => !i.claimedByUid)
          .map((inv) => (
            <div
              key={inv.id}
              className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#1B2836] border border-dashed border-slate-300 dark:border-[#243447] flex items-center justify-between text-xs"
            >
              <div>
                <span className="font-bold">{inv.assistantName}</span> •{' '}
                <span className="font-mono text-[#10B981] font-bold">{inv.assistantCode}</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  openWhatsApp(
                    inv.assistantPhone,
                    `كود دعوتك كمساعد للأستاذ ${teacherName} على NexoraEDU هو: ${inv.assistantCode}`
                  )
                }
                className="px-3 py-1 rounded-lg bg-[#22C55E] text-white font-bold cursor-pointer"
              >
                إرسال واتساب
              </button>
            </div>
          ))}
      </div>
    </div>
  );
}

function AnnouncementsSection({
  teacherId,
  senderUid,
  senderName,
  senderRole,
  groups,
  students,
  announcements,
  hasMore,
  onLoadMore,
  onSent,
}: {
  teacherId: string;
  senderUid: string;
  senderName: string;
  senderRole: 'TEACHER' | 'ASSISTANT' | 'PLATFORM_OWNER';
  groups: string[];
  students: Student[];
  announcements: { id: string; groupName: string; title: string; body: string; senderName: string }[];
  hasMore?: boolean;
  onLoadMore?: () => void;
  onSent: () => void;
}) {
  const [groupName, setGroupName] = useState('الكل');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    setSendError(null);
    try {
      await sendGroupAnnouncement({
        teacherId,
        senderUid,
        senderName,
        senderRole,
        groupName,
        title,
        body,
        students,
      });
    } catch (err) {
      setSendError(userMessage(err, 'تعذر إرسال الإشعار. لم يصل لأي طالب، حاول مرة أخرى.'));
      return;
    }
    setTitle('');
    setBody('');
    onSent();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <form
        onSubmit={handleSend}
        className="lg:col-span-5 p-5 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] space-y-3"
      >
        <h3 className="font-bold text-sm">إرسال رسالة / إعلان للمجموعة</h3>
        <select
          value={groupName}
          onChange={(e) => setGroupName(e.target.value)}
          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs font-bold outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
        >
          <option value="الكل">جميع الطلاب</option>
          {groups.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="عنوان الإعلان"
          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
        />
        <textarea
          rows={4}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="نص الرسالة..."
          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
        />
        {sendError ? <p className="text-xs font-bold text-red-600 dark:text-red-400">{sendError}</p> : null}
        <button className="w-full py-2.5 rounded-xl bg-[#10B981] text-white text-xs font-bold flex items-center justify-center gap-2">
          <Send className="w-4 h-4" />
          <span>إرسال فوري</span>
        </button>
      </form>

      <div className="lg:col-span-7 space-y-2.5">
        {announcements.map((a) => (
          <div
            key={a.id}
            className="p-4 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447]"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm">{a.title}</span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#ECFDF5] dark:bg-[#10B981]/15 text-[#10B981] dark:text-[#34D399] font-bold">
                {a.groupName}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{a.body}</p>
          </div>
        ))}
        {hasMore && onLoadMore ? (
          <button
            type="button"
            onClick={onLoadMore}
            className="w-full py-2.5 rounded-xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] text-xs font-bold text-[#10B981] cursor-pointer"
          >
            تحميل المزيد من الرسائل
          </button>
        ) : null}
      </div>
    </div>
  );
}

function AcademicsSection({
  teacherId,
  students,
  exams,
  schedules,
  materials,
  canEdit,
  examsEnabled,
  whatsappEnabled,
  hasMoreExams,
  onLoadMoreExams,
  onLockedExams,
  onLockedWhatsapp,
  onRefresh,
}: {
  teacherId: string;
  students: Student[];
  exams: { id: string; studentId?: string; studentName: string; examTitle: string; score: number; maxScore: number; examDateLabel: string }[];
  schedules: { id: string; groupName: string; dayOfWeek: string; startTime: string; location?: string | null }[];
  materials: { id: string; title: string; groupName: string; materialType: string }[];
  canEdit: boolean;
  examsEnabled: boolean;
  whatsappEnabled: boolean;
  hasMoreExams?: boolean;
  onLoadMoreExams?: () => void;
  onLockedExams: () => void;
  onLockedWhatsapp: () => void;
  onRefresh: () => void;
}) {
  const [studentId, setStudentId] = useState(students[0]?.id || '');
  const [examTitle, setExamTitle] = useState('');
  const [score, setScore] = useState('');
  const [maxScore, setMaxScore] = useState('100');
  const [examError, setExamError] = useState('');

  const handleAddExam = async (e: React.FormEvent) => {
    e.preventDefault();
    const stu = students.find((s) => s.id === studentId);
    if (!stu || !examTitle.trim() || !score) return;
    const max = Number(maxScore) || 100;
    const value = Number(score);
    if (max <= 0) {
      setExamError('الدرجة النهائية يجب أن تكون أكبر من صفر.');
      return;
    }
    if (!(value >= 0 && value <= max)) {
      setExamError(`الدرجة يجب أن تكون بين 0 و ${max}.`);
      return;
    }
    setExamError('');
    try {
      await createExamResult({
        teacherId,
        student: stu,
        examTitle,
        score: value,
        maxScore: max,
        examDateLabel: todayDateKey(),
      });
    } catch (e) {
      setExamError(e instanceof DailyLimitError ? e.message : 'تعذر رصد الدرجة، تأكد من البيانات وحاول مرة أخرى.');
      return;
    }
    setExamTitle('');
    setScore('');
    onRefresh();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <div className="p-5 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-sm flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-[#10B981]" />
            <span>الامتحانات والدرجات ({exams.length})</span>
          </h3>
          {!examsEnabled ? <FeatureLockBadge tier="Plus" /> : null}
        </div>
        {!examsEnabled ? (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#1B2836] text-center space-y-2.5">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              ميزة الامتحانات ورصد الدرجات متاحة بدءاً من باقة Plus.
            </p>
            <button
              onClick={onLockedExams}
              className="px-4 py-2 rounded-xl bg-[#10B981] text-white text-xs font-bold"
            >
              ترقية الباقة لفتح الامتحانات
            </button>
          </div>
        ) : null}
        {examsEnabled && canEdit && students.length > 0 ? (
          <form onSubmit={handleAddExam} className="space-y-2 pb-3 border-b border-slate-100 dark:border-[#243447]">
            <select
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={examTitle}
              onChange={(e) => setExamTitle(e.target.value)}
              placeholder="اسم الامتحان"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
            />
            <div className="flex gap-2">
              <input
                type="number"
                value={score}
                onChange={(e) => setScore(e.target.value)}
                placeholder="الدرجة"
                className="w-1/2 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
              />
              <input
                type="number"
                value={maxScore}
                onChange={(e) => setMaxScore(e.target.value)}
                placeholder="النهاية"
                className="w-1/2 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
              />
            </div>
            {examError ? (
              <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">
                {examError}
              </p>
            ) : null}
            <button className="w-full py-2 rounded-xl bg-[#10B981] text-white text-xs font-bold">
              رصد الدرجة
            </button>
          </form>
        ) : null}
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {exams.map((ex) => (
            <div key={ex.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#1B2836] text-xs flex justify-between">
              <div>
                <div className="font-bold">{ex.studentName}</div>
                <div className="text-slate-400">{ex.examTitle}</div>
              </div>
              <div className="flex items-center gap-2">
                <div className="font-black text-[#10B981]">
                  {ex.score}/{ex.maxScore}
                </div>
                {(() => {
                  const stu = students.find((s) => s.id === ex.studentId);
                  if (!stu) return null;
                  return (
                    <button
                      onClick={() => {
                        if (!whatsappEnabled) {
                          onLockedWhatsapp();
                          return;
                        }
                        openWhatsApp(
                          stu.guardianPhone || stu.phone,
                          examMessage({ studentName: stu.fullName, score: ex.score, maxScore: ex.maxScore, examTitle: ex.examTitle, code: stu.joinCode })
                        );
                      }}
                      className="px-2 py-1 rounded-lg bg-[#22C55E] text-white font-bold flex items-center gap-1"
                    >
                      <span>واتساب</span>
                      {!whatsappEnabled ? <TierLockPill tier="Pro" /> : null}
                    </button>
                  );
                })()}
              </div>
            </div>
          ))}
          {hasMoreExams && onLoadMoreExams ? (
            <button
              type="button"
              onClick={onLoadMoreExams}
              className="w-full py-2 rounded-xl border border-slate-200 dark:border-[#243447] text-xs font-bold text-[#10B981] cursor-pointer"
            >
              تحميل المزيد
            </button>
          ) : null}
        </div>
      </div>

      <div className="p-5 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] space-y-2.5">
        <h3 className="font-bold text-sm">جدول الحصص ({schedules.length})</h3>
        {schedules.length === 0 ? (
          <p className="text-xs text-slate-400">لا توجد حصص مسجلة في الجدول بعد.</p>
        ) : null}
        {schedules.map((sc) => (
          <div key={sc.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2836] text-xs">
            <div className="font-bold">{sc.groupName}</div>
            <div className="text-slate-400">
              {sc.dayOfWeek} • {sc.startTime} {sc.location ? `• ${sc.location}` : ''}
            </div>
          </div>
        ))}
      </div>

      <div className="p-5 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] space-y-2.5">
        <h3 className="font-bold text-sm flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#10B981]" />
          <span>المذكرات والواجبات ({materials.length})</span>
        </h3>
        {materials.length === 0 ? (
          <p className="text-xs text-slate-400">لا توجد مذكرات أو واجبات بعد.</p>
        ) : null}
        {materials.map((m) => (
          <div key={m.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2836] text-xs">
            <div className="font-bold">{m.title}</div>
            <div className="text-slate-400">
              {m.groupName} • {m.materialType}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const EXPENSE_LABELS: Record<TeacherExpense['category'], string> = {
  HALL_RENT: 'إيجار قاعة / سنتر',
  PRINTING: 'طباعة وملازم',
  ASSISTANT_SALARY: 'رواتب المساعدين',
  EQUIPMENT: 'أدوات ومعدات',
  OTHER: 'أخرى',
};

function FinanceSection({
  teacherId,
  monthKey,
  totalCollected,
  expenses,
  hasMore,
  onLoadMore,
  onRefresh,
}: {
  teacherId: string;
  monthKey: string;
  totalCollected: number;
  expenses: TeacherExpense[];
  hasMore?: boolean;
  onLoadMore?: () => void;
  onRefresh: () => void;
}) {
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<TeacherExpense['category']>('HALL_RENT');

  const totalExpenses = expenses.reduce((acc, e) => acc + e.amount, 0);
  const netProfit = totalCollected - totalExpenses;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !amount) return;
    await createTeacherExpense({
      teacherId,
      monthKey,
      category,
      title,
      amount: Number(amount),
      expenseDateLabel: todayDateKey(),
    });
    setTitle('');
    setAmount('');
    onRefresh();
  };

  const [delExpense, setDelExpense] = useState<{ id: string; title: string } | null>(null);


  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard title="إجمالي الإيرادات" value={formatCurrency(totalCollected)} accent="teal" />
        <KpiCard title="إجمالي المصروفات" value={formatCurrency(totalExpenses)} accent="amber" />
        <KpiCard title="صافي الربح" value={formatCurrency(netProfit)} accent="emerald" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleAdd}
          className="lg:col-span-5 p-5 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] space-y-3"
        >
          <h3 className="font-bold text-sm">إضافة مصروف تشغيلي (سري للمعلم فقط)</h3>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as TeacherExpense['category'])}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
          >
            {Object.entries(EXPENSE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="بيان المصروف"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
          />
          <input
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="المبلغ (ج.م)"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
          />
          <button className="w-full py-2.5 rounded-xl bg-[#10B981] text-white text-xs font-bold">
            حفظ المصروف
          </button>
        </form>

        <div className="lg:col-span-7 space-y-2.5">
          {expenses.map((ex) => (
            <div
              key={ex.id}
              className="p-4 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] flex items-center justify-between text-xs"
            >
              <div>
                <div className="font-bold text-sm">{ex.title}</div>
                <div className="text-slate-400">
                  {EXPENSE_LABELS[ex.category] ?? ex.category} • {ex.expenseDateLabel}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-black text-red-500">{formatCurrency(ex.amount)}</span>
                <button
                  type="button"
                  onClick={() => setDelExpense(ex)}
                  aria-label={`حذف المصروف ${ex.title}`}
                  className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-red-500 hover:bg-red-50 dark:hover:bg-[#3D161E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
          {hasMore && onLoadMore ? (
            <button
              type="button"
              onClick={onLoadMore}
              className="w-full py-2.5 rounded-xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] text-xs font-bold text-[#10B981] cursor-pointer"
            >
              تحميل المزيد من المصروفات
            </button>
          ) : null}
        </div>
      </div>
      {delExpense ? (
        <ConfirmDialog
          title="تأكيد حذف المصروف"
          message={`هل تريد حذف "${delExpense.title}"؟`}
          confirmLabel="حذف"
          onConfirm={async () => {
            await deleteTeacherExpense(delExpense.id);
            onRefresh();
            setDelExpense(null);
          }}
          onClose={() => setDelExpense(null)}
        />
      ) : null}
    </div>
  );
}

function SupportSection({
  profile,
  userEmail,
  teacherId,
  teacherName,
  tickets,
  onCreated,
}: {
  profile: UserProfile;
  userEmail: string;
  teacherId: string;
  teacherName: string;
  tickets: { id: string; subject: string; description: string; status: string; ownerReply?: string | null }[];
  onCreated: () => void;
}) {
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !description.trim()) return;
    await createSupportTicket({
      reporterUid: profile.userId,
      reporterName: profile.displayName,
      reporterEmail: userEmail,
      reporterRole: profile.accountMode,
      affiliatedTeacherId: teacherId,
      affiliatedTeacherName: teacherName,
      category: 'TECHNICAL',
      subject,
      description,
    });
    setSubject('');
    setDescription('');
    onCreated();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 p-5 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] space-y-3"
      >
        <h3 className="font-bold text-sm">إرسال تذكرة دعم فني لمالك المنصة</h3>
        <input
          type="text"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="عنوان المشكلة"
          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
        />
        <textarea
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="اشرح التفاصيل..."
          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-xs outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50"
        />
        <button className="w-full py-2.5 rounded-xl bg-[#10B981] text-white text-xs font-bold">
          إرسال التذكرة
        </button>
      </form>

      <div className="lg:col-span-7 space-y-2.5">
        {tickets.map((t) => (
          <div
            key={t.id}
            className="p-4 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] space-y-1.5 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm">{t.subject}</span>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#1B2836] font-bold">
                {t.status}
              </span>
            </div>
            <p className="text-slate-500 dark:text-slate-300">{t.description}</p>
            {t.ownerReply ? (
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-[#0B352A] text-emerald-700 dark:text-emerald-300 font-semibold">
                رد الإدارة: {t.ownerReply}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
