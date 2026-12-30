import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { TeacherWelcome } from './TeacherWelcome';
import { isNewAccount, saveWelcomeSeen, welcomeSeenHere } from '../lib/welcome';
import { DialogGuard } from './DialogGuard';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { doc, onSnapshot, type DocumentSnapshot } from 'firebase/firestore';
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
  LogOut,
  Megaphone,
  MessageCircle,
  Moon,
  Plus,
  Link2,
  Printer,
  QrCode,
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
import { ChevronDown, LayoutGrid, Monitor, PanelRightClose, PanelRightOpen, Pencil, ReceiptText, Settings, X as CloseIcon } from 'lucide-react';
import { db } from '../lib/firebase';
import { fetchTeacherOfferings, savePublicOffering } from '../lib/marketplaceApi';
import type { PublicOffering } from '../types/marketplace';
import {
  createAssistantAccount,
  createClassSchedule,
  updateClassSchedule,
  updateStudyMaterial,
  createExamResult,
  createOrUpdateStudent,
  createStudyMaterial,
  createSupportTicket,
  createTeacherExpense,
  deleteClassSchedule,
  deleteStudentRecord,
  deleteStudyMaterial,
  deleteTeacherExpense,
  fetchAnnouncementsPage,
  fetchAssistantsAndInvites,
  fetchExamsPage,
  fetchAllStudents,
  countActiveStudents,
  fetchStudentGroupNames,
  fetchAttendanceSession,
  fetchStudentById,
  fetchStudentsByGroup,
  fetchStudentsPage,
  fetchStudyMaterials,
  fetchSupportTickets,
  fetchTeacherExpensesPage,
  fetchWorkspaceAggregates,
  fetchWorkspaceSummary,
  getOrCreateWorkspaceCryptoKey,
  recordAttendanceEntry,
  recordBulkAttendanceBatch,
  searchStudentsPrefix,
  uploadStudyMaterialFile,
  sendGroupAnnouncement,
  updateStaffPermissions,
} from '../lib/firestoreApi';
import { randomTempPassword } from '../lib/tempPassword';
import { isMasked } from '../lib/crypto';
import { useToday } from '../hooks/useToday';
import { installTelemetryFlushListeners, setTelemetryTeacher } from '../lib/telemetryTracker';
import {
  normalizeArabicName,
  withTitle,
  currentMonthKey,
  exportXlsx,
  printTable,
  formatCurrency,
  formatDateDMY,
  formatMonthYearAr,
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
  StaffAccess,
  Student,
  Subscription,
  TeacherExpense,
  UserProfile,
} from '../types/models';
const AccountSettingsCard = lazy(() => import('./AccountSettingsCard').then((m) => ({ default: m.AccountSettingsCard })));
const BulkGradingModal = lazy(() => import('./BulkGradingModal').then((m) => ({ default: m.BulkGradingModal })));
const StudentDetailPanel = lazy(() => import('./StudentDetailPanel').then((m) => ({ default: m.StudentDetailPanel })));
const TeacherDashboard = lazy(() => import('./TeacherDashboard').then((m) => ({ default: m.TeacherDashboard })));
const PaymentReviewSection = lazy(() => import('./PaymentReviewSection').then((m) => ({ default: m.PaymentReviewSection })));
const PaymentMethodsSection = lazy(() => import('./PaymentMethodsSection').then((m) => ({ default: m.PaymentMethodsSection })));
const PlatformBillSection = lazy(() => import('./PlatformBillSection').then((m) => ({ default: m.PlatformBillSection })));
const ActiveStudentsCard = lazy(() => import('./PlatformBillSection').then((m) => ({ default: m.ActiveStudentsCard })));
const QrScannerModal = lazy(() => import('./QrScannerModal').then((m) => ({ default: m.QrScannerModal })));
const CollectionPie = lazy(() => import('./CollectionPie'));
import { ConfirmDialog, StudentFormModal } from './TeacherModals';
import { PaymentModal } from './PaymentModal';
import { StudentGroupsModal } from './StudentGroupsModal';
import { FeeModal } from './FeeModal';
import {
  addStudentToGroup,
  cancelPayment,
  fetchCancelledPayments,
  chargesOf,
  createGroup,
  createGuardianInviteLink,
  fetchOverdueCharges,
  fetchStudentCharges,
  payCharge,
  setChargeDiscount,
  unlinkStudentAccount,
} from '../lib/enrollmentApi';
import { attendanceSlot, groupIdFor, groupRows, groupsLabel, groupsOf, inGroup, namesOf, rowFor, withGroups, type GroupRef } from '../lib/groups';
import { printReceipt } from '../lib/receipt';
import { countToReview } from '../lib/directPaymentsApi';
import { StudentImportModal, type ImportResult } from './StudentImportModal';
import { StudentCardModal } from './StudentCardModal';
import { AddStudentChooser } from './AddStudentChooser';
import { SessionsBoard } from './SessionsBoard';
import { DailyCollection } from './DailyCollection';
import { ActivityLogSection } from './ActivityLogSection';
import { minutesOf, sessionsOn } from '../lib/sessions';
import { findByCard, schedulesQuery, sessionChangesQuery, setStudentStatus } from '../lib/workspaceApi';
import { StudentReadySheet } from './StudentReadySheet';
import { BrandingSettingsModal } from './addons/BrandingSettingsModal';
import { ParentDailyDigestModal } from './addons/ParentDailyDigestModal';

// Heavy add-on views stay out of the main bundle until opened.
const QuestionBankSection = lazy(() =>
  import('./addons/QuestionBankSection').then((m) => ({ default: m.QuestionBankSection }))
);
const MarketplaceTeacherSection = lazy(() =>
  import('./MarketplaceTeacherSection').then((m) => ({ default: m.MarketplaceTeacherSection }))
);
const OnlineLessonsSection = lazy(() =>
  import('./OnlineLessonsSection').then((m) => ({ default: m.OnlineLessonsSection }))
);
import type { PlannedRow } from '../lib/studentImport';
import {
  buildGuardianInviteUrl,
  buildParentMagicUrl,
  buildStudentInviteUrl,
  createParentMagicLink,
  createStudentInviteLink,
  portalLink,
  revokeParentMagicLink,
  publishPortalCard,
  onPortalSyncError,
} from '../lib/portalApi';
import { absenceMessage, examMessage, welcomeMessage, paymentReceiptMessage, paymentReminderMessage } from '../lib/whatsappTemplates';
import { guardianUidsOf, safeHttpsUrl } from '../lib/utils';


import { InstallAndNotifyBanner } from './InstallAndNotifyBanner';
import { NotificationsInbox } from './NotificationsInbox';
import { AmbientBg } from './ThemeSwitch';
import { FEATURE_REGISTRY, type FeatureKey } from '../lib/featureFlags';
import { usePlanUsage } from '../hooks/usePlanUsage';
import {
  SHARED_STALE_MS,
  monthSubsQuery,
  removeRosterStudent,
  replaceStudentSubs,
  rosterPartKey,
  rosterQuery,
  upsertMonthSub,
  upsertRosterStudent,
} from '../lib/rosterCache';
import { userMessage } from '../lib/userMessage';
import { teacherOrigin } from '../lib/hosts';
import { EducationBackground, type EducationScreen } from '../backgrounds/EducationBackground';
import { isStrongPassword } from '../lib/passwordRule';

type PortalTab =
  | 'dashboard'
  | 'students'
  | 'attendance'
  | 'subscriptions'
  | 'assistants'
  | 'announcements'
  | 'marketplace'
  | 'lessons'
  | 'academics'
  | 'finance'
  | 'paymentReview'
  | 'paymentMethods'
  | 'platformBill'

  | 'activity'
  | 'support'
  | 'settings';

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


const PATH_TO_TAB: Record<string, PortalTab> = {
  '/': 'dashboard',
  '/dashboard': 'dashboard',
  '/students': 'students',
  '/attendance': 'attendance',
  '/subscriptions': 'subscriptions',
  '/assistants': 'assistants',
  '/announcements': 'announcements',
  '/messages': 'announcements',
  '/marketplace': 'marketplace',
  '/lessons': 'lessons',
  '/online-classes': 'lessons',
  '/academics': 'academics',
  '/exams': 'academics',
  '/finance': 'finance',
  '/expenses': 'finance',
  // screens of the old online payments, hidden since students pay the teacher directly: saved links still open something
  '/wallet': 'platformBill',
  '/money/earnings': 'platformBill',
  '/money/online-payments': 'subscriptions',
  '/payment-review': 'paymentReview',
  '/money/payment-methods': 'paymentMethods',
  '/money/platform-bill': 'platformBill',
  '/money': 'subscriptions',

  '/activity': 'activity',
  '/support': 'support',
  '/settings': 'settings',
};

const TAB_TO_PATH: Record<PortalTab, string> = {
  dashboard: '/dashboard',
  students: '/students',
  attendance: '/attendance',
  subscriptions: '/subscriptions',
  assistants: '/assistants',
  announcements: '/messages',
  marketplace: '/marketplace',
  lessons: '/online-classes',
  academics: '/exams',
  finance: '/expenses',
  paymentReview: '/payment-review',
  paymentMethods: '/money/payment-methods',
  platformBill: '/money/platform-bill',

  activity: '/activity',
  support: '/support',
  settings: '/settings',
};

const TAB_BACKGROUNDS: Partial<Record<string, EducationScreen>> = {
  students: 'students',
  attendance: 'attendance',
  academics: 'exams',
  announcements: 'messages',
  support: 'messages',
  settings: 'profile',
};

const backgroundForTab = (tab: string): EducationScreen => TAB_BACKGROUNDS[tab] ?? 'dashboard';

const ATT_AR: Record<AttendanceStatus, string> = { PRESENT: 'حاضر', LATE: 'متأخر', ABSENT: 'غائب', EXCUSED: 'بعذر' };

/** How many are waiting, beside a menu item. */
function NavBadge({ n }: { n?: number }) {
  return n ? <span aria-label={`${n} محتاج مراجعة`} className="min-w-5 h-5 px-1.5 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">{n > 99 ? '99+' : n}</span> : null;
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
  const [tab, setTab] = useState<PortalTab>(() => {
    try {
      const pathKey = window.location.pathname.replace(/\/+$/, '') || '/';
      if (pathKey !== '/' && PATH_TO_TAB[pathKey]) return PATH_TO_TAB[pathKey];
      const saved = sessionStorage.getItem('nexora_teacher_active_tab') as PortalTab | null;
      if (saved && saved in TAB_TO_PATH) return saved;
    } catch {
      // ignore storage errors
    }
    return 'dashboard';
  });
  useEffect(() => {
    try {
      sessionStorage.setItem('nexora_teacher_active_tab', tab);
      const targetPath = TAB_TO_PATH[tab];
      if (targetPath && window.location.pathname !== targetPath) {
        // the sign-up form is behind us: "back" must not land on its address
        const go = window.location.pathname === '/signup' ? 'replaceState' : 'pushState';
        window.history[go]({ tab }, '', `${targetPath}${window.location.search}`);
      }
    } catch {
      // ignore storage errors
    }
  }, [tab]);
  useEffect(() => {
    const onPop = () => {
      const pathKey = window.location.pathname.replace(/\/+$/, '') || '/';
      const next = PATH_TO_TAB[pathKey];
      if (next) setTab(next);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const [moreOpen, setMoreOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarMoreOpen, setSidebarMoreOpen] = useState(true);
  const today = useToday();
  const [dateKey, setDateKey] = useState(today);
  // A sheet left open on "today" moves to the new day after midnight; a day picked by hand stays.
  const lastToday = useRef(today);
  const [monthKey, setMonthKey] = useState(currentMonthKey());
  useEffect(() => {
    const before = lastToday.current;
    lastToday.current = today;
    if (before === today) return;
    setDateKey((d) => (d === before ? today : d));
    setMonthKey((m) => (m === before.slice(0, 7) ? today.slice(0, 7) : m));
  }, [today]);
  const [subStatusFilter, setSubStatusFilter] = useState<'ALL' | 'UNPAID' | 'PAID' | 'OVERDUE' | 'TODAY' | 'CANCELLED'>(() => {
    try {
      const f = new URLSearchParams(window.location.search).get('filter')?.toLowerCase();
      if (f === 'unpaid' || f === 'overdue') return 'UNPAID';
      if (f === 'paid') return 'PAID';
      if (f === 'today') return 'TODAY';
    } catch {
      // ignore
    }
    return 'ALL';
  });
  useEffect(() => {
    if (tab === 'subscriptions') {
      try {
        const f = new URLSearchParams(window.location.search).get('filter')?.toLowerCase();
        if (f === 'unpaid' || f === 'overdue') setSubStatusFilter('UNPAID');
        else if (f === 'paid') setSubStatusFilter('PAID');
        else if (f === 'today') setSubStatusFilter('TODAY');
      } catch {
        // ignore
      }
    }
  }, [tab]);
  const [selectedGroup, setSelectedGroup] = useState<string>('الكل');
  const [searchText, setSearchText] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Cursor pagination state for students & sub-lists
  const [extraStudents, setExtraStudents] = useState<Student[]>([]);
  const [lastVisibleDoc, setLastVisibleDoc] = useState<DocumentSnapshot | null>(null);
  const [hasMoreStudents, setHasMoreStudents] = useState(false);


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
  /** The sheet a scan is written on. null = today: only the attendance tab, showing another day, scans onto that day. */
  const [scanDate, setScanDate] = useState<string | null>(null);
  const openScanner = (sheet: string | null = null) => {
    setScanDate(sheet && sheet !== todayDateKey() ? sheet : null);
    setShowQrModal(true);
  };
  const [studentFormTarget, setStudentFormTarget] = useState<Student | null | undefined>(undefined);
  const [startNewGroup, setStartNewGroup] = useState(false);
  const [readyStudent, setReadyStudent] = useState<Student | null>(null);
  const [readySent, setReadySent] = useState({ guardian: false, student: false });
  const [deleteStudentTarget, setDeleteStudentTarget] = useState<Student | null>(null);
  const [revokeLinkTarget, setRevokeLinkTarget] = useState<Student | null>(null);
  const [revokingLink, setRevokingLink] = useState(false);
  const [deletingStudent, setDeletingStudent] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<{
    student: Student;
    charge: Subscription;
  } | null>(null);
  const [cardTarget, setCardTarget] = useState<Student | null>(null);
  const [choosingAdd, setChoosingAdd] = useState(false);
  const [showStopped, setShowStopped] = useState(false);
  const [stopTarget, setStopTarget] = useState<Student | null>(null);
  const [stopping, setStopping] = useState(false);
  const [groupsTarget, setGroupsTarget] = useState<Student | null>(null);
  const [feeTarget, setFeeTarget] = useState<Student | null>(null);
  const [unlinkTarget, setUnlinkTarget] = useState<{ student: Student; kind: 'STUDENT' | 'GUARDIAN' } | null>(null);
  const [unlinking, setUnlinking] = useState(false);
  // a scanned student of several groups: the teacher says which class this is
  const [groupPick, setGroupPick] = useState<{ student: Student; groups: GroupRef[]; done: (g: GroupRef | null) => void } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [showWelcome, setShowWelcome] = useState<boolean>(
    () => profile.accountMode === 'TEACHER' && !isOwnerInspecting && !profile.welcomeSeenAt && !welcomeSeenHere(profile.userId) && isNewAccount(profile.createdAt?.toMillis())
  );

  // RBAC flags
  const isAssistant = profile.accountMode === 'ASSISTANT' && !isOwnerInspecting;
  const canScanQr = !isAssistant || Boolean(staffAccess?.canScanQr);
  const canManageStudents = !isAssistant || Boolean(staffAccess?.canManageStudents);
  const canManageSubscriptions = !isAssistant || Boolean(staffAccess?.canManageSubscriptions);
  const canSendGroupMessages = !isAssistant || Boolean(staffAccess?.canSendGroupMessages);
  const canManageExams = !isAssistant || Boolean(staffAccess?.canManageExams);
  const canManageLessons = !isAssistant || (staffAccess?.canManageLessons ?? (canManageStudents || canSendGroupMessages));
  const canManageRequests = !isAssistant || (staffAccess?.canManageRequests ?? canManageStudents);
  const canReviewPayments = !isAssistant || Boolean(staffAccess?.canReviewPayments);
  const canManageAssistants = !isAssistant;
  // Same split as firestore.rules: an assistant with none of these gets names and cards only, and no grades.
  const namesOnly = !(canManageStudents || canManageSubscriptions || canSendGroupMessages || canManageExams || canManageRequests);
  const canSeeStudents = !namesOnly || canScanQr;
  // Opening a closed screen by its address lands on the dashboard, like the hidden menu item.
  const tabClosed =
    ((tab === 'students' || tab === 'attendance') && !canSeeStudents) ||
    (tab === 'academics' && !canManageExams) ||
    (tab === 'lessons' && !canManageLessons) ||
    (tab === 'marketplace' && !canManageRequests) ||
    (tab === 'paymentReview' && !canReviewPayments) ||
    ((tab === 'activity' || tab === 'paymentMethods' || tab === 'platformBill') && isAssistant);
  useEffect(() => {
    if (tabClosed) setTab('dashboard');
  }, [tabClosed]);
  const canViewFinance = !isAssistant;

  // Live workspace info: centre branding, workspace code and the suspended flag
  const planUsage = usePlanUsage(workspaceTeacherId, isAssistant);

  const toReview = useQuery({
    queryKey: ['ws-receipts-count', workspaceTeacherId],
    queryFn: () => countToReview(workspaceTeacherId),
    enabled: canReviewPayments && !isOwnerInspecting,
    staleTime: 5 * 60 * 1000,
  });

  // Track read telemetry cleanly (1 buffered flush/min max, disabled for assistants & inspection)
  useEffect(() => {
    const enabled = !isAssistant && !isOwnerInspecting;
    setTelemetryTeacher(workspaceTeacherId, enabled);
    if (!enabled) return;
    return installTelemetryFlushListeners(workspaceTeacherId);
  }, [workspaceTeacherId, isAssistant, isOwnerInspecting]);
  // Every feature is free for every teacher; the platform's revenue is the per-student commission only.
  // Centre identity (customBranding add-on); falls back to the NexoraEdu look.
  const branding = planUsage.usage?.branding ?? null;
  const centerTitle = branding?.centerName?.trim() || 'NexoraEdu';
  const centerLogo = branding?.logoDataUrl || '/icon-192.png';
  const [addonModal, setAddonModal] = useState<'branding' | 'digest' | null>(null);
  const openAddon = (key: FeatureKey) => {
    // each add-on lives in the page where it is used; the header pill just takes the teacher there
    if (key === 'customBranding') setTab('settings');
    else if (key === 'parentDailyDigest') setTab('attendance');
    else if (key === 'aiQuestionBank') {
      setQbOpen(true);
      setTab('academics');
    }
  };
  const [qbOpen, setQbOpen] = useState(false);


  const sendWelcome = (stu: Student, forGuardian: boolean) => {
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

  const copyTextQuietly = async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        return true;
      } catch {
        return false;
      }
    }
  };

  /** Personal links: the page behind them shows the student, teacher and groups, then links the account to this record. */
  const sendInvite = async (stu: Student, forGuardian: boolean) => {
    try {
      const { token } = forGuardian ? await createGuardianInviteLink(stu.id) : await createStudentInviteLink(stu.id);
      const url = forGuardian ? buildGuardianInviteUrl(token) : buildStudentInviteUrl(token);
      await copyTextQuietly(url);
      const msg = (
        forGuardian
          ? [
              `أهلاً بحضرتك ولي أمر الطالب/ة ${stu.fullName} 👋`,
              `معاك ${workspaceTeacherName}.`,
              'افتح الرابط واعمل حساب بالإيميل أو جوجل (أو ادخل بحسابك لو عندك واحد) عشان تتابع حضور ودرجات واشتراكات أولادك من مكان واحد:',
              url,
            ]
          : [
              `أهلاً يا ${stu.fullName} 👋`,
              `معاك ${workspaceTeacherName}.`,
              'افتح الرابط واعمل حساب بالإيميل أو جوجل، ولو عندك حساب مع مدرس تاني ادخل بنفس الحساب. هتلاقي حصصك ودرجاتك وحضورك كلها فيه:',
              url,
            ]
      ).join('\n');
      const phone = forGuardian ? stu.guardianPhone || stu.phone : stu.phone;
      if (phone) openWhatsApp(phone, msg);
      showToast(phone ? 'تم نسخ رابط الدعوة وفتح واتساب' : 'تم نسخ رابط الدعوة (أضف رقم الهاتف لإرساله على واتساب مباشرة)');
    } catch (err) {
      showToast(userMessage(err, 'تعذر إنشاء رابط الدعوة — حاول مرة أخرى'));
    }
  };

  /** The same personal link, without WhatsApp: copied and shown so the teacher can send it anywhere. */
  const copyInviteLink = async (stu: Student, forGuardian: boolean) => {
    try {
      const { token } = forGuardian ? await createGuardianInviteLink(stu.id) : await createStudentInviteLink(stu.id);
      const url = forGuardian ? buildGuardianInviteUrl(token) : buildStudentInviteUrl(token);
      await copyTextQuietly(url);
      setInviteLink({ url, guardian: forGuardian });
      showToast('تم نسخ رابط الدعوة. الرابط ظاهر تحت الأزرار لو النسخ مش شغال.');
    } catch (err) {
      showToast(userMessage(err, 'تعذر إنشاء رابط الدعوة — حاول مرة أخرى'));
    }
  };

  const sendParentMagicLinkViaWhatsApp = async (stu: Student) => {
    try {
      const { token } = await createParentMagicLink(stu.id);
      const url = buildParentMagicUrl(token);
      await copyTextQuietly(url);
      const msg = [
        `أهلاً بحضرتك ولي أمر الطالب/ة ${stu.fullName} 👋`,
        `معاك ${workspaceTeacherName}.`,
        `تقدر تتابع حضور وغياب ودرجات وحالة اشتراك ابنك من الرابط ده مباشرة بدون تسجيل دخول أو باسورد:`,
        url,
      ].join('\n');
      const targetPhone = stu.guardianPhone || stu.phone;
      if (targetPhone) {
        openWhatsApp(targetPhone, msg);
        showToast('تم تجهيز رابط متابعة ولي الأمر ونسخه وفتح واتساب');
      } else {
        showToast('تم نسخ رابط متابعة ولي الأمر (أضف رقم الهاتف لإرساله مباشرة عبر واتساب)');
      }
    } catch {
      showToast('تعذر إنشاء رابط متابعة ولي الأمر — حاول مرة أخرى');
    }
  };

  const [showImport, setShowImport] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const isK = e.code === 'KeyK' || e.key === 'k' || e.key === 'K' || e.key === 'ن';
      if ((e.ctrlKey || e.metaKey) && isK) {
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => searchRef.current?.focus());
      } else if (e.key === 'Escape' && searchOpen) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchOpen]);

  /** Saves the reviewed file: new students get a file and a card, known ones only join the group. */
  const importStudents = async (plan: PlannedRow[], chosen: Set<number>, progress: (done: number) => void): Promise<ImportResult> => {
    if (!cryptoKey && !keyFetched) throw new Error('جاري تجهيز التشفير، حاول بعد ثوانٍ.');
    const nextGroups = new Set(groups);
    const created = new Map<number, Student>();
    let joined = 0;
    let done = 0;
    try {
      for (let i = 0; i < plan.length; i++) {
        if (!chosen.has(i)) continue;
        const { row, kind, existing, sameAs } = plan[i];
        nextGroups.add(row.groupName);
        if (kind === 'GROUP') {
          const id = existing?.id ?? created.get(sameAs ?? -1)?.id;
          if (id) {
            await addStudentToGroup(id, row.groupName);
            joined++;
          }
        } else {
          await createOrUpdateStudent({
            teacherId: workspaceTeacherId,
            teacherName: workspaceTeacherName,
            subject: workspaceSubject || undefined,
            cryptoKey,
            ...row,
            nextGroupsCount: nextGroups.size,
            onCreated: (s) => created.set(i, s),
          });
        }
        progress(++done);
      }
    } catch {
      throw new Error(`تمت إضافة ${created.size} طالب ثم توقف الاستيراد (الصلاحيات أو الاتصال). ارفع نفس الملف تاني وهيكمل من غير تكرار.`);
    } finally {
      // only what an import changes; the other screens keep what they already loaded
      const changed = ['ws-students-all', 'ws-students-p1', 'ws-students-search', 'ws-group', 'ws-groups', 'ws-count', 'ws-summary', 'ws-agg', 'ws-subs'];
      await Promise.all(changed.map((key) => qc.invalidateQueries({ queryKey: [key] })));
      void planUsage.invalidate();
    }
    const skipped = plan.length - chosen.size;
    return {
      message: `تمت إضافة ${created.size} طالب${joined ? `، و${joined} اتضافوا لمجموعة تانية من غير رسوم زيادة` : ''}${skipped ? `، وتم تخطي ${skipped}` : ''}.`,
      created: [...created.values()],
    };
  };

  /** Asks first who is being added: new, already here, or already on the platform. */
  const openAddStudent = () => setChoosingAdd(true);
  const openNewStudent = () => {
    setChoosingAdd(false);
    setStartNewGroup(false);
    setStudentFormTarget(null);
  };

  /** A group exists through its students, so creating one means adding its first student. */
  const openNewGroup = () => {
    setStartNewGroup(true);
    setStudentFormTarget(null);
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  // a failed portal-card publish used to vanish: the teacher now hears about it once
  useEffect(() => {
    let warned = false;
    onPortalSyncError(() => {
      if (warned) return;
      warned = true;
      showToast('تعذر تحديث بطاقة الطالب على بوابة الكود. الطالب ممكن يشوف بيانات قديمة لحد التحديث الجاي.');
    });
    return () => onPortalSyncError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  // The roster is shared with the dashboard (lib/rosterCache). While a fresh copy is in memory every
  // screen uses it and the paged, search, count and group queries below stay off.
  const needsAllStudents = tab === 'attendance' || tab === 'subscriptions';
  // the stopped students are spread over the whole list, so showing them needs all of it
  // and a grade can be for any student
  const wantRoster = namesOnly
    ? canScanQr
    : needsAllStudents || (tab === 'students' && showStopped) || (tab === 'academics' && canManageExams && !qbOpen);
  const keyReady = !canManageStudents || keyFetched;
  const {
    data: fullRosterData = null,
    isFetching: loadingAllStudents,
    isError: rosterError,
    dataUpdatedAt: rosterUpdatedAt,
  } = useQuery({
    ...rosterQuery(workspaceTeacherId, cryptoKey, namesOnly),
    enabled: wantRoster && keyReady,
  });
  const { data: rosterPart = null } = useQuery<Student[] | null>({ queryKey: rosterPartKey(workspaceTeacherId), queryFn: () => null, enabled: false });
  const rosterFresh = namesOnly || (Boolean(fullRosterData) && Date.now() - rosterUpdatedAt < SHARED_STALE_MS);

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
    enabled:
      keyReady &&
      !rosterFresh &&
      (tab === 'students' || tab === 'announcements' || (tab === 'academics' && qbOpen) || rosterError),
    staleTime: 2 * 60 * 1000,
  });

  // Debounced server prefix search (>= 2 chars)
  const { data: searchedStudents = [] } = useQuery({
    queryKey: ['ws-students-search', workspaceTeacherId, debouncedSearch, Boolean(cryptoKey)],
    queryFn: () => searchStudentsPrefix(workspaceTeacherId, debouncedSearch, cryptoKey),
    enabled: debouncedSearch.length >= 2 && keyReady && !rosterFresh,
    staleTime: 60 * 1000,
  });

  // Without a cached roster the Students tab never downloads it: a count for the header, about one read per
  // group for the group chips, and only the chosen group's students when filtering.
  const { data: studentTotal } = useQuery({
    queryKey: ['ws-count', workspaceTeacherId],
    queryFn: () => countActiveStudents(workspaceTeacherId),
    enabled: tab === 'students' && !rosterFresh,
    staleTime: 5 * 60 * 1000,
  });
  const { data: groupNames } = useQuery({
    queryKey: ['ws-groups', workspaceTeacherId],
    // needs the (teacherId, groupName) index; until it is deployed the chips come from the loaded students
    queryFn: () => fetchStudentGroupNames(workspaceTeacherId).catch(() => []),
    // also with a cached roster: a group that has no students yet is known only from here (about one read per group)
    enabled:
      ['students', 'announcements', 'academics', 'lessons', 'marketplace'].includes(tab) || studentFormTarget !== undefined,
    staleTime: 10 * 60 * 1000,
  });
  const filteringGroup = tab === 'students' && selectedGroup !== 'الكل';
  const { data: groupRoster } = useQuery({
    queryKey: ['ws-group', workspaceTeacherId, selectedGroup, Boolean(cryptoKey)],
    queryFn: () => fetchStudentsByGroup(workspaceTeacherId, selectedGroup, cryptoKey),
    enabled: filteringGroup && keyReady && !rosterFresh,
    staleTime: 5 * 60 * 1000,
  });

  const allLoadedStudents = useMemo(() => {
    // the server finds only how a name starts, so an older copy in memory is searched too (middle names, phones, codes)
    const searchOld = debouncedSearch.length >= 2 && fullRosterData;
    const whole = wantRoster || rosterFresh || searchOld ? fullRosterData ?? (tab === 'attendance' ? rosterPart : null) : filteringGroup ? groupRoster : null;
    const map = new Map<string, Student>();
    (whole ?? firstPageData?.students ?? []).forEach((s) => map.set(s.id, s));
    if (!whole) extraStudents.forEach((s) => map.set(s.id, s));
    if (debouncedSearch.length >= 2 && !rosterFresh) {
      searchedStudents.forEach((s) => map.set(s.id, s));
    }
    return Array.from(map.values());
  }, [wantRoster, rosterFresh, fullRosterData, rosterPart, tab, filteringGroup, groupRoster, firstPageData, extraStudents, searchedStudents, debouncedSearch]);

  const studentsForExport = async (): Promise<Student[]> => {
    if (debouncedSearch) return filteredStudents;
    const all = await qc.fetchQuery(rosterQuery(workspaceTeacherId, cryptoKey, namesOnly)).catch(() => null);
    if (!all) {
      showToast('تعذر جلب كل الطلاب: تم تصدير الطلاب المعروضين فقط');
      return filteredStudents;
    }
    return all.filter((s) => inGroup(s, selectedGroup) && (tab === 'subscriptions' || s.status !== 'INACTIVE'));
  };

  const groups = useMemo(() => {
    const set = new Set<string>();
    allLoadedStudents.forEach((s) => namesOf(s).forEach((g) => set.add(g)));
    groupNames?.forEach((g) => set.add(g));
    return Array.from(set).sort();
  }, [allLoadedStudents, groupNames]);

  const filteredStudents = useMemo(() => {
    return allLoadedStudents.filter((s) => {
      if (!inGroup(s, selectedGroup)) return false;
      // stopped students: found by search, listed on request, and kept in the money list for what they still owe
      if (tab === 'students' && !debouncedSearch && (s.status === 'INACTIVE') !== showStopped) return false;
      if (debouncedSearch) {
        const fold = (v: string) => normalizeArabicName(v).toLowerCase();
        const q = fold(debouncedSearch);
        const digits = q.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/\D/g, '');
        const phoneHit =
          digits.length >= 3 &&
          [s.phone, s.guardianPhone].some((ph) => (ph ?? '').replace(/\D/g, '').includes(digits));
        return (
          fold(s.fullName).includes(q) ||
          s.joinCode.toLowerCase().includes(q) ||
          fold(groupsLabel(s)).includes(q) ||
          phoneHit
        );
      }
      return true;
    });
  }, [allLoadedStudents, selectedGroup, debouncedSearch, tab, showStopped]);
  const activeStudents = useMemo(() => allLoadedStudents.filter((s) => s.status !== 'INACTIVE'), [allLoadedStudents]);

  // Single-doc real-time listener on /attendance_sessions/{teacherId}_{dateKey}
  const [attendanceSession, setAttendanceSession] = useState<AttendanceSessionDoc>({
    teacherId: workspaceTeacherId,
    dateKey,
    entries: {},
  });

  /** Right after the date changes, the sheet in memory is still the other day's. */
  const sheetReady = attendanceSession.dateKey === dateKey;
  // a stopped student stays on the sheets of the days they came
  const attendanceRows = useMemo(
    () => groupRows(filteredStudents, selectedGroup).filter((s) => s.status !== 'INACTIVE' || attendanceSlot(attendanceSession, s).entry),
    [filteredStudents, selectedGroup, attendanceSession]
  );

  // the dashboard and the scanner show today's sheet whatever day the attendance tab is on
  const sheetDate = showQrModal ? scanDate ?? today : tab === 'attendance' ? dateKey : today;
  const sheetLoaded = useRef('');
  useEffect(() => {
    // the header QR button works from every tab and must see the current sheet
    if (tab !== 'dashboard' && tab !== 'attendance' && !showQrModal) return;
    const unsub = onSnapshot(
      doc(db, 'attendance_sessions', `${workspaceTeacherId}_${sheetDate}`),
      (snap) => {
        sheetLoaded.current = sheetDate;
        if (snap.exists()) {
          const data = snap.data();
          setAttendanceSession({
            teacherId: workspaceTeacherId,
            dateKey: sheetDate,
            entries: (data.entries as AttendanceSessionDoc['entries']) || {},
          });
        } else {
          setAttendanceSession({ teacherId: workspaceTeacherId, dateKey: sheetDate, entries: {} });
        }
      },
      () => {
      // keep what is on screen for this day; never show another day's sheet
      setAttendanceSession((prev) =>
        prev?.dateKey === sheetDate && prev.teacherId === workspaceTeacherId
          ? prev
          : { teacherId: workspaceTeacherId, dateKey: sheetDate, entries: {} }
      );
      showToast('تعذر تحميل كشف الحضور');
    }
    );
    return () => unsub();
  }, [workspaceTeacherId, sheetDate, tab, showQrModal]);

  // the attendance sheet shows its own month, whatever month the money screen is on
  const chargeMonth = tab === 'attendance' ? dateKey.slice(0, 7) : monthKey;
  // The whole month, not a first page: a student missing from the list would show as unpaid.
  const { data: monthSubs = [], isFetching: loadingSubs, isSuccess: subsLoaded, isLoadingError: subsFailed, refetch: refetchSubs } = useQuery({
    ...monthSubsQuery(workspaceTeacherId, chargeMonth),
    enabled: canManageSubscriptions && needsAllStudents,
  });

  const subsByStudentId = useMemo(() => {
    const map = new Map<string, Subscription[]>();
    monthSubs.forEach((s) => map.set(s.studentId, [...(map.get(s.studentId) ?? []), s]));
    return map;
  }, [monthSubs]);
  const chargesFor = (stu: Student) => chargesOf(stu, chargeMonth, subsByStudentId.get(stu.id));

  // Unpaid charges of earlier months, downloaded only when that list is opened.
  const { data: overdueCharges, isFetching: loadingOverdue, isError: overdueError } = useQuery({
    queryKey: ['ws-overdue', workspaceTeacherId, currentMonthKey()],
    queryFn: () => fetchOverdueCharges(workspaceTeacherId, currentMonthKey()),
    enabled: tab === 'subscriptions' && canManageSubscriptions && subStatusFilter === 'OVERDUE',
    staleTime: 5 * 60 * 1000,
  });

  // Cancelled payments of the chosen month, downloaded only when that list is opened.
  const { data: cancelledPayments, isFetching: loadingCancelled, isError: cancelledError } = useQuery({
    queryKey: ['ws-cancelled-payments', workspaceTeacherId, monthKey],
    queryFn: () => fetchCancelledPayments(workspaceTeacherId, monthKey),
    enabled: tab === 'subscriptions' && canManageSubscriptions && subStatusFilter === 'CANCELLED',
    staleTime: 5 * 60 * 1000,
  });

  /** Puts a changed charge in every cached list, so no list is downloaded again. */
  const storeCharge = (c: Subscription) => {
    upsertMonthSub(qc, workspaceTeacherId, c.monthKey, c);
    qc.setQueryData<Subscription[]>(['ws-overdue', workspaceTeacherId, currentMonthKey()], (list) => {
      if (!list) return list;
      const rest = list.filter((x) => x.id !== c.id);
      return c.status === 'UNPAID' && c.amount > 0 && c.monthKey < currentMonthKey() ? [c, ...rest] : rest;
    });
    setPaymentTarget((t) => (t ? { ...t, charge: c } : t));
    void qc.invalidateQueries({ queryKey: ['ws-day-payments'] });
    void qc.invalidateQueries({ queryKey: ['ws-summary'] });
    void qc.invalidateQueries({ queryKey: ['ws-agg'] });
    void qc.invalidateQueries({ queryKey: ['student-overview', workspaceTeacherId, c.studentId] });
  };

  /** One student's charges of a month, read again after the server may have changed them. */
  const refreshCharges = async (studentId: string, month: string) => {
    const list = await fetchStudentCharges(workspaceTeacherId, studentId, month);
    replaceStudentSubs(qc, workspaceTeacherId, month, studentId, list);
    return list;
  };

  /** Opens the payment dialog on fresh numbers: the cached month can be minutes old. */
  const openPayment = async (student: Student, charge: Subscription) => {
    setPaymentTarget({ student, charge });
    const list = await refreshCharges(student.id, charge.monthKey).catch(() => null);
    const now = list?.find((c) => c.id === charge.id);
    if (now) setPaymentTarget((t) => (t?.charge.id === charge.id ? { ...t, charge: now } : t));
  };

  /** Shows a changed student everywhere without downloading the lists again. */
  const storeStudent = (next: Student) => {
    upsertRosterStudent(qc, workspaceTeacherId, next);
    setDetailStudent((d) => (d?.id === next.id ? next : d));
    setGroupsTarget((g) => (g?.id === next.id ? next : g));
    for (const key of ['ws-groups', 'ws-group', 'ws-students-p1', 'ws-students-search', 'ws-summary']) {
      const refreshed = qc.invalidateQueries({ queryKey: [key] });
      // the first page starts again without the pages under it: keep the changed student on screen
      if (key === 'ws-students-p1') void refreshed.then(() => setExtraStudents((list) => [...list.filter((s) => s.id !== next.id), next]));
    }
    // the server settles this month's charge a moment after the record changes
    if (canManageSubscriptions) window.setTimeout(() => void refreshCharges(next.id, currentMonthKey()).catch(() => undefined), 3000);
  };

  const receiptOf = (stu: Student, c: Subscription) => ({
    receiptNumber: c.receiptNumber || '-',
    studentName: stu.fullName,
    teacherName: workspaceTeacherName,
    subject: workspaceSubject,
    groupName: groupsLabel(stu),
    monthKey: c.monthKey,
    originalAmount: c.originalAmount ?? c.amount,
    discount: c.discount ?? 0,
    amount: c.paidAmount,
    method: c.paymentMethod ?? null,
    paidDate: c.paidDateLabel ?? null,
  });
  const sendReceipt = (stu: Student, c: Subscription) =>
    openWhatsApp(
      stu.guardianPhone || stu.phone,
      paymentReceiptMessage({ studentName: stu.fullName, monthKey: c.monthKey, code: stu.joinCode, amount: c.paidAmount, receiptNumber: c.receiptNumber })
    );

  const { data: announcementsPage = [], isLoadingError: announcementsFailed, refetch: refetchAnnouncements } = useQuery({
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

  const { data: assistantsData, isLoadingError: assistantsFailed, refetch: refetchAssistants } = useQuery({
    queryKey: ['ws-assistants', workspaceTeacherId],
    queryFn: () => fetchAssistantsAndInvites(workspaceTeacherId),
    enabled: tab === 'assistants' && canManageAssistants,
    staleTime: 2 * 60 * 1000,
  });

  const { data: examsPage = [], isLoadingError: examsFailed, refetch: refetchExams } = useQuery({
    queryKey: ['ws-exams', workspaceTeacherId],
    queryFn: async () => {
      const page = await fetchExamsPage(workspaceTeacherId, null, 25);
      setExamsCursor(page.lastVisible);
      setHasMoreExams(page.hasMore);
      setExtraExams([]);
      return page.items;
    },
    enabled: tab === 'academics' && canManageExams,
    staleTime: 2 * 60 * 1000,
  });

  const exams = useMemo(() => {
    const map = new Map<string, ExamResult>();
    examsPage.forEach((e) => map.set(e.id, e));
    extraExams.forEach((e) => map.set(e.id, e));
    return Array.from(map.values());
  }, [examsPage, extraExams]);

  const { data: schedules = [], isSuccess: schedulesLoaded, isLoadingError: schedulesFailed, refetch: refetchSchedules } = useQuery({
    ...schedulesQuery(workspaceTeacherId),
    enabled: (tab === 'academics' && canManageExams) || tab === 'attendance',
  });
  const { data: sessionChanges = [] } = useQuery({
    ...sessionChangesQuery(workspaceTeacherId),
    enabled: tab === 'attendance',
  });
  /** The classes of the chosen day. A past day shows what was recorded, so a later change of the timetable never rewrites it. */
  const daySessions = useMemo(() => {
    if (tab !== 'attendance') return [];
    const recorded = new Map<string, number>();
    Object.values(attendanceSession.entries).forEach((e) => recorded.set(e.groupName, (recorded.get(e.groupName) ?? 0) + 1));
    const planned = dateKey >= todayDateKey() ? sessionsOn(dateKey, schedules, sessionChanges) : [];
    const list = planned.map((s) => ({ key: s.key, groupName: s.groupName, time: s.startTime, cancelled: s.cancelled, extra: s.extra, recorded: recorded.get(s.groupName) ?? 0 }));
    recorded.forEach((n, groupName) => {
      if (groupName && !planned.some((s) => s.groupName === groupName)) list.push({ key: groupName, groupName, time: '', cancelled: false, extra: false, recorded: n });
    });
    return list;
  }, [tab, attendanceSession, dateKey, schedules, sessionChanges]);

  const { data: materials = [], isSuccess: materialsLoaded, isLoadingError: materialsFailed, refetch: refetchMaterials } = useQuery({
    queryKey: ['ws-materials', workspaceTeacherId],
    queryFn: () => fetchStudyMaterials(workspaceTeacherId),
    enabled: tab === 'academics' && canManageExams,
    staleTime: 2 * 60 * 1000,
  });

  const { data: expensesPage = [], isLoadingError: expensesFailed, refetch: refetchExpenses } = useQuery({
    queryKey: ['ws-expenses', workspaceTeacherId, monthKey],
    queryFn: async () => {
      // the whole month: the net profit is wrong with a part of it
      const page = await fetchTeacherExpensesPage(workspaceTeacherId, monthKey, null, 500);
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

  const { data: myTickets = [], isLoadingError: ticketsFailed, refetch: refetchTickets } = useQuery({
    queryKey: ['ws-my-tickets', profile.userId],
    queryFn: () => fetchSupportTickets(profile.userId),
    enabled: tab === 'support',
    staleTime: 2 * 60 * 1000,
  });

  /** Lists of the open page that did not load: said out loud, so an empty list is never taken for "nothing here". */
  const failedLists = (
    [
      [subsFailed && (tab === 'subscriptions' || (tab === 'attendance' && canManageSubscriptions)), 'الاشتراكات', refetchSubs],
      [announcementsFailed && tab === 'announcements', 'الرسائل', refetchAnnouncements],
      [assistantsFailed && tab === 'assistants', 'المساعدين', refetchAssistants],
      [examsFailed && tab === 'academics', 'الدرجات', refetchExams],
      [schedulesFailed && (tab === 'academics' || tab === 'attendance'), 'جدول الحصص', refetchSchedules],
      [materialsFailed && tab === 'academics', 'المذكرات والواجبات', refetchMaterials],
      [expensesFailed && tab === 'finance', 'المصروفات', refetchExpenses],
      [ticketsFailed && tab === 'support', 'تذاكر الدعم', refetchTickets],
    ] as const
  ).filter(([failed]) => failed);

  // KPI metrics
  /** Each row has one status, so the counters never overlap. */
  const attendanceCount = (status: AttendanceStatus) =>
    attendanceRows.filter((s) => attendanceSlot(attendanceSession, s).entry?.status === status).length;
  const attendanceStudents = new Set(attendanceRows.map((s) => s.id)).size;

  const totalCollected = monthSubs.length
    ? monthSubs.reduce((acc, s) => acc + s.paidAmount, 0)
    : summary?.paidByMonth?.[monthKey] ?? aggregates?.monthlyCollectedSum ?? 0;
  const remainingDue = allLoadedStudents.reduce(
    (acc, s) => acc + chargesFor(s).reduce((sum, c) => sum + (c.status === 'PAID' ? 0 : c.amount), 0),
    0
  );
  const totalExpected = totalCollected + remainingDue;
  const collectionPct =
    totalExpected > 0 ? Math.min(100, Math.round((totalCollected * 100) / totalExpected)) : 0;

  // One row per student and month, whatever the number of groups.
  const moneyRows = useMemo(() => {
    if (tab !== 'subscriptions' || subStatusFilter === 'CANCELLED' || subStatusFilter === 'TODAY') return [];
    if (subStatusFilter === 'OVERDUE') {
      const byId = new Map(filteredStudents.map((s) => [s.id, s]));
      return (overdueCharges ?? []).flatMap((charge) => {
        const stu = byId.get(charge.studentId);
        return stu ? [{ stu, charge }] : [];
      });
    }
    return filteredStudents.flatMap((stu) =>
      chargesOf(stu, monthKey, subsByStudentId.get(stu.id))
        .filter((c) => subStatusFilter === 'ALL' || c.status === subStatusFilter)
        .map((charge) => ({ stu, charge }))
    );
  }, [tab, subStatusFilter, filteredStudents, overdueCharges, monthKey, subsByStudentId]);

  const handleLoadMoreStudents = async () => {
    if (!lastVisibleDoc) return;
    const res = await fetchStudentsPage(workspaceTeacherId, cryptoKey, lastVisibleDoc, 25);
    setExtraStudents((prev) => [...prev, ...res.students]);
    setLastVisibleDoc(res.lastVisible);
    setHasMoreStudents(res.hasMore);
  };

  const handleQrScan = async (parsed: ParsedFaslyQr): Promise<string> => {
    const hit = await findByCard(workspaceTeacherId, parsed, allLoadedStudents, namesOnly);
    if ('problem' in hit) {
      throw new Error(
        hit.problem === 'AMBIGUOUS'
          ? 'البطاقة دي على أكتر من سجل عندك. راجع السجلين واربط الصح أو احذف المكرر، وبعدها سجّل الحضور.'
          : 'هذا الطالب غير مسجّل في مساحتك. أضفه أولاً، ولو عنده حساب على المنصة ابعتله دعوة ربط من صفحته.'
      );
    }
    const stu = hit.student;
    if (stu.status === 'INACTIVE') throw new Error(`${stu.fullName} موقوف عندك. رجّعه من صفحته الأول.`);
    const mine = groupsOf(stu);
    let group: GroupRef | null = mine.find((g) => g.name === selectedGroup) ?? mine[0] ?? null;
    if (mine.length > 1 && !inGroup(stu, selectedGroup === 'الكل' ? '' : selectedGroup)) {
      const scanned = stu;
      group = await new Promise<GroupRef | null>((done) => setGroupPick({ student: scanned, groups: mine, done }));
      setGroupPick(null);
      if (!group) throw new Error('لم يتم اختيار المجموعة، فلم يُسجَّل الحضور');
    }
    const row = rowFor(stu, group);
    // read at the moment of the scan: the scanner can stay open past midnight
    const day = scanDate ?? todayDateKey();
    const sheet =
      attendanceSession.dateKey === day && sheetLoaded.current === day ? attendanceSession : await fetchAttendanceSession(workspaceTeacherId, day);
    const prev = attendanceSlot(sheet, row).entry;
    // corrected to absent or excused, the student is arriving now and not leaving
    const cameIn = prev?.status === 'PRESENT' || prev?.status === 'LATE';
    const isSecondScan = Boolean(cameIn && prev?.checkInTime && !prev?.checkOutTime);
    // a card left in front of the camera must not check the student straight out
    if (isSecondScan && Date.now() - (prev?.checkInMillis ?? 0) < 5 * 60 * 1000) {
      return `حضور ${stu.fullName} مسجّل بالفعل`;
    }
    await recordAttendanceEntry({
      teacherId: workspaceTeacherId,
      student: row,
      dateKey: day,
      status: isSecondScan ? prev?.status || 'PRESENT' : 'PRESENT',
      recordedByUid: profile.userId,
      recordedByRole: isOwnerInspecting
        ? 'PLATFORM_OWNER'
        : isAssistant
        ? 'ASSISTANT'
        : 'TEACHER',
      recordedViaQr: true,
      isCheckOut: isSecondScan,
      existingSession: sheet,
    });
    return isSecondScan
      ? `تم تسجيل انصراف ${stu.fullName} بنجاح`
      : `تم تسجيل حضور ${stu.fullName} بنجاح`;
  };

  const navItems: {
    id: PortalTab;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
    badge?: number;
  }[] = [
    { id: 'dashboard', label: 'الرئيسية', icon: <LayoutDashboard className="w-4 h-4" />, visible: true },
    { id: 'students', label: 'الطلاب والمجموعات', icon: <Users className="w-4 h-4" />, visible: canSeeStudents },
    { id: 'attendance', label: 'كشف الحضور السريع', icon: <UserCheck className="w-4 h-4" />, visible: canSeeStudents },
    { id: 'subscriptions', label: 'المدفوعات', icon: <CreditCard className="w-4 h-4" />, visible: canManageSubscriptions },
    { id: 'paymentReview', label: 'مراجعة المدفوعات', icon: <ReceiptText className="w-4 h-4" />, visible: canReviewPayments, badge: toReview.data },
    {
      id: 'assistants',
      label: 'إدارة المساعدين',
      icon: <Shield className="w-4 h-4" />,
      visible: canManageAssistants,
    },
    { id: 'announcements', label: 'رسائل المجموعات', icon: <Megaphone className="w-4 h-4" />, visible: canSendGroupMessages },
    { id: 'marketplace', label: 'صفحتي العامة والطلبات', icon: <LayoutGrid className="w-4 h-4" />, visible: canManageRequests },
    { id: 'lessons', label: 'الحصص الأونلاين', icon: <Monitor className="w-4 h-4" />, visible: canManageLessons },
    {
      id: 'academics',
      label: 'الامتحانات والجدول',
      icon: <GraduationCap className="w-4 h-4" />,
      visible: canManageExams,
    },
    {
      id: 'finance',
      label: 'المصروفات والأرباح',
      icon: <Wallet className="w-4 h-4" />,
      visible: false,
    },

    { id: 'activity', label: 'سجل النشاط', icon: <BookOpen className="w-4 h-4" />, visible: !isAssistant },
    { id: 'support', label: 'الدعم الفني', icon: <LifeBuoy className="w-4 h-4" />, visible: !isOwnerInspecting },
    { id: 'settings', label: 'الإعدادات', icon: <Settings className="w-4 h-4" />, visible: true },
  ];


  const [detailStudent, setDetailStudent] = useState<Student | null>(null);
  /** The invite link just created, shown as text so the teacher can copy it without WhatsApp. */
  const [inviteLink, setInviteLink] = useState<{ url: string; guardian: boolean } | null>(null);
  const [groupOfferings, setGroupOfferings] = useState<PublicOffering[]>([]);
  const [offerBusy, setOfferBusy] = useState(false);
  const [offerGroupDraft, setOfferGroupDraft] = useState<string | null>(null);
  const canOfferGroups = !isAssistant && !isOwnerInspecting && canManageRequests;
  useEffect(() => {
    if (!canOfferGroups || tab !== 'students' || !workspaceTeacherId) return;
    let alive = true;
    fetchTeacherOfferings(workspaceTeacherId, false)
      .then((list) => alive && setGroupOfferings(list))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [canOfferGroups, tab, workspaceTeacherId]);
  const toggleGroupOffering = async (group: string) => {
    const existing = groupOfferings.find((o) => o.linkedGroupName === group);
    if (!existing) {
      setOfferGroupDraft(group);
      setTab('marketplace');
      return;
    }
    setOfferBusy(true);
    try {
      const { id, teacherId: _t, teacherName: _n, teacherPublished: _p, seatsTaken: _s, createdAt: _c, updatedAt: _u, ...rest } = existing;
      void _t; void _n; void _p; void _s; void _c; void _u;
      await savePublicOffering(
        workspaceTeacherId,
        workspaceTeacherName,
        existing.teacherPublished,
        { ...rest, isOpenForEnrollment: !existing.isOpenForEnrollment },
        id
      );
      setGroupOfferings((list) => list.map((o) => (o.id === id ? { ...o, isOpenForEnrollment: !o.isOpenForEnrollment } : o)));
    } catch (e) {
      showToast(userMessage(e, 'تعذر تغيير حالة الحجز. حاول مرة أخرى.'));
    } finally {
      setOfferBusy(false);
    }
  };

  /** Slim row: WhatsApp (guardian) + QR + edit + "⋯" opening the full student page. */
  const studentRowActions = (stu: Student, variant: 'mobile' | 'desktop') => {
    const sz = variant === 'mobile' ? 'min-h-10 px-3 py-2 rounded-xl' : 'px-2.5 py-1.5 rounded-lg';
    return (
      <>
        {stu.namesOnly ? null : (
          <button
            type="button"
            onClick={() => sendWelcome(stu, true)}
            className={`${sz} bg-[#15803D] text-white font-bold flex items-center gap-1.5`}
          >
            <span>واتساب ولي الأمر</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setCardTarget(stu);
          }}
          className={`${sz} bg-[var(--glass-bg-soft)] font-bold flex items-center gap-1.5`}
          title="معاينة بطاقة الحضور وتنزيلها وطباعتها"
          aria-label={`بطاقة ${stu.fullName}`}
        >
          <QrCode className="w-3.5 h-3.5" />
          <span>البطاقة</span>
        </button>
        {canManageStudents ? (
          <button
            type="button"
            onClick={() => setStudentFormTarget(stu)}
            className={`${sz} border border-[var(--glass-border)] font-bold`}
          >
            تعديل
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setDetailStudent(stu)}
          aria-label={`المزيد عن ${stu.fullName}`}
          title="بيانات الطالب الكاملة والروابط"
          className={`${sz} border border-[var(--glass-border)] font-bold flex items-center gap-1.5 ms-auto`}
        >
          <span>⋯</span>
          <span>التفاصيل</span>
        </button>
      </>
    );
  };

  /** Everything that used to crowd the row, grouped inside the student page. */
  const studentPanelActions = (stu: Student) => {
    const btn = 'min-h-10 px-3 py-2 rounded-xl font-bold flex items-center gap-1.5';
    return (
      <>
        {canManageStudents ? (
          <>
            <button type="button" onClick={() => setGroupsTarget(stu)} className={`${btn} accent-btn`}>
              <Users className="w-3.5 h-3.5" />
              <span>المجموعات: إضافة أو نقل</span>
            </button>
            <button type="button" onClick={() => setStopTarget(stu)} className={`${btn} border border-amber-500/40 text-amber-800 dark:text-amber-200`} title="إيقاف الطالب عندك بس. كل القديم بيفضل محفوظ">
              <span>{stu.status === 'INACTIVE' ? 'رجوع الطالب' : 'إيقاف الطالب (ساب المدرس)'}</span>
            </button>
            {stu.studentUid ? (
              <button type="button" onClick={() => setUnlinkTarget({ student: stu, kind: 'STUDENT' })} className={`${btn} border border-[var(--glass-border)]`} title="الحساب مربوط بالفعل. افصله لو اتربط بالشخص الغلط">
                <span>حساب الطالب مربوط ✓ (فصل)</span>
              </button>
            ) : (
              <>
                <button type="button" onClick={() => void sendInvite(stu, false)} className={`${btn} bg-blue-600/15 text-blue-700 dark:text-blue-300`} title="رابط شخصي يعمل منه الطالب حسابه ويربطه ببياناته عندك">
                  <Link2 className="w-3.5 h-3.5" />
                  <span>إرسال دعوة للطالب</span>
                </button>
                <button type="button" onClick={() => void copyInviteLink(stu, false)} className={`${btn} bg-[var(--glass-bg-soft)]`} title="نفس الرابط بدون واتساب: يتنسخ ويظهر هنا">
                  <Copy className="w-3.5 h-3.5" />
                  <span>انسخ رابط الدعوة</span>
                </button>
              </>
            )}
            <button type="button" onClick={() => void sendInvite(stu, true)} className={`${btn} bg-amber-500/15 text-amber-700 dark:text-amber-300`} title="رابط يعمل منه ولي الأمر حساب ويتابع كل أولاده">
              <Link2 className="w-3.5 h-3.5" />
              <span>دعوة ولي الأمر</span>
            </button>
            <button type="button" onClick={() => void copyInviteLink(stu, true)} className={`${btn} bg-[var(--glass-bg-soft)]`} title="نفس رابط ولي الأمر بدون واتساب">
              <Copy className="w-3.5 h-3.5" />
              <span>انسخ دعوة ولي الأمر</span>
            </button>
            {guardianUidsOf(stu).length ? (
              <button type="button" onClick={() => setUnlinkTarget({ student: stu, kind: 'GUARDIAN' })} className={`${btn} border border-[var(--glass-border)]`}>
                <span>أولياء أمور مربوطين: {guardianUidsOf(stu).length} (فصل)</span>
              </button>
            ) : null}
            <button type="button" onClick={() => void sendParentMagicLinkViaWhatsApp(stu)} className={`${btn} bg-amber-500/15 text-amber-700 dark:text-amber-300`} title="رابط متابعة لولي الأمر بدون تسجيل دخول">
              <Link2 className="w-3.5 h-3.5" />
              <span>رابط ولي الأمر</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDetailStudent(null);
                setRevokeLinkTarget(stu);
              }}
              className={`${btn} bg-red-500/10 text-red-700 dark:text-red-300`}
              title="الرابط اللي اتبعت لولي الأمر هيبطل يفتح"
            >
              <span>إيقاف رابط ولي الأمر</span>
            </button>
            <button type="button" onClick={() => void copyPortalLinkFor(stu)} className={`${btn} bg-[var(--accent)]/15 text-[var(--accent)]`}>
              <Link2 className="w-3.5 h-3.5" />
              <span>رابط البوابة</span>
            </button>
            {inviteLink ? (
              <div className="w-full mt-1 p-2.5 rounded-xl bg-[var(--glass-bg-soft)] text-[11px] space-y-1">
                <div className="font-bold">{inviteLink.guardian ? 'رابط دعوة ولي الأمر' : 'رابط دعوة الطالب'} — صالح 7 أيام</div>
                <div dir="ltr" className="break-all select-all font-mono">{inviteLink.url}</div>
              </div>
            ) : null}
          </>
        ) : null}
        {canManageSubscriptions ? (
          <button type="button" onClick={() => setFeeTarget(stu)} className={`${btn} border border-[var(--accent-border)] text-[var(--accent)]`}>
            <span>تغيير قيمة الاشتراك</span>
          </button>
        ) : null}
        <button type="button" onClick={() => setCardTarget(stu)} className={`${btn} border border-[var(--glass-border)]`}>
          <QrCode className="w-3.5 h-3.5" />
          <span>بطاقة الحضور</span>
        </button>
        {stu.namesOnly ? null : (
          <button type="button" onClick={() => sendWelcome(stu, false)} className={`${btn} bg-[#16A34A] text-white`}>
            <span>واتساب الطالب</span>
          </button>
        )}
        {canManageStudents ? (
          <button
            type="button"
            onClick={() => {
              setDetailStudent(null);
              setDeleteStudentTarget(stu);
            }}
            className={`${btn} text-red-600 dark:text-red-400 border border-red-500/30 ms-auto`}
            title="لسجل اتضاف بالغلط. لو الطالب بس ساب المدرس استخدم «إيقاف الطالب»"
          >
            <Trash2 className="w-4 h-4" />
            <span>حذف الطالب</span>
          </button>
        ) : null}
      </>
    );
  };

  const academicsTabsBar =
    tab === 'academics' ? (
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="أقسام الامتحانات">
        {[
          { open: false, label: 'الامتحانات والجدول' },
          { open: true, label: 'بنك الأسئلة والامتحان الذكي' },
        ].map((t) => (
          <button
            key={t.label}
            type="button"
            role="tab"
            aria-selected={qbOpen === t.open}
            onClick={() => setQbOpen(t.open)}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
              qbOpen === t.open ? 'accent-btn' : 'glass-card text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
    ) : null;

  const isMoneyTab =
    tab === 'subscriptions' || tab === 'finance' || tab === 'paymentMethods' || tab === 'platformBill';
  const isNavActive = (id: PortalTab) => (id === 'subscriptions' ? isMoneyTab : tab === id);

  const moneyTabsBar = isMoneyTab ? (
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="أقسام المدفوعات">
      {(
        [
          { id: 'subscriptions' as const, label: 'التحصيل من الطلاب', show: canManageSubscriptions },
          { id: 'paymentMethods' as const, label: 'طرق استلام الدفع', show: !isAssistant },
          { id: 'finance' as const, label: 'المصروفات والربح', show: canViewFinance },
          { id: 'platformBill' as const, label: 'رسوم المنصة', show: !isAssistant },
        ]
      )
        .filter((t) => t.show)
        .map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
              tab === t.id ? 'accent-btn' : 'glass-card text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            {t.label}
          </button>
        ))}
    </div>
  ) : null;

  const selectNavItem = (item: (typeof navItems)[number]) => {
    setTab(item.id);
  };


  /** Shared sidebar content. `expanded` = labels visible. */
  const renderSidebarBody = (expanded: boolean) => {
    const primaryNavIds: PortalTab[] = ['dashboard', 'students', 'attendance', 'subscriptions', 'paymentReview', 'academics'];
    const visibleItems = navItems.filter((n) => n.visible);
    const primaryItems = visibleItems.filter((n) => primaryNavIds.includes(n.id));
    const moreItems = visibleItems.filter((n) => !primaryNavIds.includes(n.id));
    const hasActiveInMore = moreItems.some((n) => n.id === tab);

    const renderNavButton = (item: (typeof navItems)[number]) => {
      const active = isNavActive(item.id);
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => selectNavItem(item)}
          title={!expanded ? item.label : undefined}
          aria-label={item.label}
          aria-current={active ? 'page' : undefined}
          className={`w-full min-h-10 flex items-center gap-3 rounded-full text-sm font-bold transition cursor-pointer ${
            expanded ? 'justify-between px-3.5 py-2' : 'justify-center px-0 py-2'
          } ${
            active
              ? 'accent-btn'
              : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--glass-bg-soft)]'
          }`}
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="relative shrink-0">{item.icon}{!expanded && item.badge ? <span className="absolute -top-1 -end-1 w-2 h-2 rounded-full bg-red-600" /> : null}</span>
            {expanded ? <span className="truncate">{item.label}</span> : null}
          </span>
          {expanded ? <NavBadge n={item.badge} /> : null}
        </button>
      );
    };

    return (
      <>
        <div>
          <div className={`flex items-center gap-2.5 mb-4 ${expanded ? 'px-1 py-1.5' : 'flex-col justify-center py-1.5 gap-2'}`}>
            <button
              type="button"
              onClick={() => {
                setTab('dashboard');
              }}
              className={`flex items-center gap-2.5 min-w-0 cursor-pointer ${expanded ? 'flex-1' : 'justify-center'}`}
            >
              <img
                src={centerLogo}
                alt={centerTitle}
                className="w-10 h-10 rounded-xl object-cover shrink-0 ring-1 ring-white/15 shadow-sm"
              />
              {expanded ? (
                <div className="min-w-0 flex-1 text-start">
                  <div className="font-black text-base text-[var(--text-main)] leading-tight truncate">{centerTitle}</div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate">
                    {isAssistant ? 'بوابة مساعد المدرس' : 'منصة المدرس والمساعدين'}
                  </div>
                </div>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              title={expanded ? 'طي القائمة الجانبية' : 'توسيع القائمة الجانبية'}
              aria-label={expanded ? 'طي القائمة الجانبية' : 'توسيع القائمة الجانبية'}
              className="w-8 h-8 flex items-center justify-center rounded-full glass-pill-btn text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer shrink-0"
            >
              {expanded ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
            </button>
          </div>

          <nav aria-label="التنقل الرئيسي" className="space-y-1">
            {primaryItems.map(renderNavButton)}

            {moreItems.length > 0 ? (
              <div className="pt-2 mt-2 border-t border-[var(--glass-border)] space-y-1">
                {expanded ? (
                  <button
                    type="button"
                    onClick={() => setSidebarMoreOpen((o) => !o)}
                    aria-expanded={sidebarMoreOpen}
                    className={`w-full min-h-9 px-3.5 py-1.5 rounded-full flex items-center justify-between text-xs font-bold transition cursor-pointer ${
                      hasActiveInMore && !sidebarMoreOpen
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--text-subtle)] hover:text-[var(--text-main)] hover:bg-[var(--glass-bg-soft)]'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span>المزيد</span>
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${sidebarMoreOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                ) : null}
                {(!expanded || sidebarMoreOpen) ? moreItems.map(renderNavButton) : null}
              </div>
            ) : null}
          </nav>
        </div>

        <div className="mt-auto shrink-0 space-y-2 pt-3 border-t border-[var(--glass-border)]">
          <button
            type="button"
            onClick={onLogout}
            title={!expanded ? 'تسجيل الخروج' : undefined}
            aria-label="تسجيل الخروج"
            className={`w-full min-h-10 flex items-center gap-2 rounded-full text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer transition ${
              expanded ? 'px-3.5 py-2 justify-center' : 'justify-center'
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {expanded ? <span>تسجيل الخروج</span> : null}
          </button>
        </div>
      </>
    );
  };


  // Rules already refuse writes for a suspended workspace; say so instead of letting each save fail.
  // Lifts by itself on reactivation through the workspace listener in usePlanUsage.
  if (!isOwnerInspecting && planUsage.usage?.subscriptionStatus === 'suspended') {
    return (
      <div className="min-h-dvh flex items-center justify-center p-6 bg-[var(--bg-base)] text-[var(--text-main)]">
        <div role="alert" className="max-w-md w-full p-7 rounded-3xl glass-card text-center space-y-4">
          <h2 className="font-black text-lg">هذه المساحة موقوفة مؤقتاً</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {isAssistant
              ? 'تم إيقاف مساحة المدرس من إدارة المنصة. يرجى التواصل مع المدرس.'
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
      {/* Desktop Floating Glass Sidebar (laptops/desktops only) */}
      <aside
        aria-label="القائمة الجانبية"
        className={`no-print hidden lg:flex relative z-10 shrink-0 flex-col justify-between m-3 me-0 rounded-[28px] glass-strong p-3.5 overflow-y-auto overflow-x-hidden transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[78px]' : 'w-[264px]'
        }`}
      >
        {renderSidebarBody(!sidebarCollapsed)}
      </aside>

      {/* Main Column */}
      {/* above the sidebar, so that dialogs opened inside this column cover it */}
      <div className="relative z-20 flex-1 flex flex-col min-w-0 overflow-y-auto overflow-x-hidden">
        <EducationBackground screen={backgroundForTab(tab)} />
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

        {/* Mobile/Tablet Floating Glass Top Navbar + Desktop Utility Strip (scrolls naturally, no sticky overlap) */}
        <header className="no-print shrink-0 pt-3 sm:pt-4 px-3 sm:px-5">
          {/* Desktop: frameless compact utility corner (no header bar!) */}
          <div className="hidden lg:flex max-w-7xl mx-auto items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setSearchOpen((v) => !v);
                window.setTimeout(() => searchRef.current?.focus(), 40);
              }}
              aria-label="بحث سريع"
              title="بحث سريع (Ctrl+K)"
              className="glass-pill-btn h-10 px-3.5 rounded-full flex items-center gap-2 text-xs text-[var(--text-muted)] cursor-pointer transition"
            >
              <Search className="w-4 h-4 text-[var(--accent)]" />
              <span className="font-medium">بحث</span>
              <kbd className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--glass-bg)] border border-[var(--glass-border)] tabular-nums">
                Ctrl+K
              </kbd>
            </button>
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={isDark ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
              title={isDark ? 'الوضع الفاتح' : 'الوضع الداكن'}
              className="glass-pill-btn h-10 w-10 rounded-full flex items-center justify-center cursor-pointer transition"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-slate-600" />}
            </button>
            {!isOwnerInspecting ? (
              <NotificationsInbox
                uid={profile.userId}
                role={isAssistant ? 'ASSISTANT' : 'TEACHER'}
                ownerUid={workspaceTeacherId}
                canReviewPayments={canReviewPayments}
                onNotifyToast={showToast}
                onOpenInstallGuide={() => setInstallGuideOpen(true)}
              />
            ) : null}
          </div>

          {/* Mobile / Tablet: clean top navbar (no sidebar drawer) */}
          <div className="lg:hidden glass-strong rounded-full px-3 sm:px-4 min-h-14 py-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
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

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSearchOpen((v) => !v);
                  window.setTimeout(() => searchRef.current?.focus(), 40);
                }}
                aria-label="بحث سريع"
                title="بحث سريع (Ctrl+K)"
                className="glass-pill-btn h-10 px-2.5 rounded-full flex items-center gap-2 text-xs text-[var(--text-muted)] cursor-pointer transition"
              >
                <Search className="w-4 h-4 text-[var(--accent)]" />
                <span className="hidden sm:inline font-medium">بحث</span>
              </button>
              <button
                type="button"
                onClick={onToggleDark}
                aria-label={isDark ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
                title={isDark ? 'الوضع الفاتح' : 'الوضع الداكن'}
                className="glass-pill-btn h-10 w-10 rounded-full flex items-center justify-center cursor-pointer transition"
              >
                {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-slate-600" />}
              </button>
              {!isOwnerInspecting ? (
                <NotificationsInbox
                  uid={profile.userId}
                  role={isAssistant ? 'ASSISTANT' : 'TEACHER'}
                  ownerUid={workspaceTeacherId}
                  canReviewPayments={canReviewPayments}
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
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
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

        <main className="max-w-7xl w-full mx-auto px-3 sm:px-5 pt-4 sm:pt-5 pb-28 lg:pb-8 space-y-5">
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
          {failedLists.length ? (
            <div role="alert" className="p-4 rounded-2xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs font-bold flex flex-wrap items-center justify-between gap-3">
              <span>تعذر تحميل: {failedLists.map(([, label]) => label).join('، ')}. تحقق من الاتصال.</span>
              <button type="button" onClick={() => failedLists.forEach(([, , retry]) => void retry())} className="min-h-11 px-5 rounded-xl bg-red-600 text-white cursor-pointer">
                إعادة المحاولة
              </button>
            </div>
          ) : null}
          {showWelcome && tab === 'dashboard' ? (
            <TeacherWelcome
              teacherId={workspaceTeacherId}
              name={workspaceTeacherName}
              email={userEmail}
              onPaymentMethods={() => setTab('paymentMethods')}
              onNewGroup={openNewGroup}
              onNewStudent={() => {
                setTab('students');
                openAddStudent();
              }}
              onClose={() => {
                setShowWelcome(false);
                if (!profile.welcomeSeenAt) saveWelcomeSeen(profile.userId);
              }}
            />
          ) : null}
          {/* TAB: DASHBOARD */}
          {tab === 'dashboard' ? (
            <div className="space-y-5">
              <Suspense fallback={null}>
                {isAssistant ? null : <ActiveStudentsCard teacherId={workspaceTeacherId} onOpen={() => setTab('platformBill')} />}
                <TeacherDashboard
                  cryptoKey={cryptoKey}
                  keyReady={keyReady}
                  teacherId={workspaceTeacherId}
                  teacherName={workspaceTeacherName}
                  todaySession={attendanceSession}
                  isDark={isDark}
                  canAttendance={canScanQr}
                  canFinance={canManageSubscriptions}
                  canManageStudents={canManageStudents}
                  canExams={canManageExams}
                  canGrades={canManageStudents || canManageExams}
                  namesOnly={namesOnly}
                  onAddStudent={openAddStudent}
                  onScanQr={() => openScanner()}
                  showRevenueHistory={!isAssistant}
                  canExport={!isAssistant}

                  onNavigate={(target, group) => {
                    if (target === 'attendance') setDateKey(todayDateKey());
                    if (target === 'subscriptions') setMonthKey(currentMonthKey());
                    if (group || target === 'attendance') setSelectedGroup(group ?? 'الكل');
                    setTab(target);
                  }}
                  addonChips={(() => {
                    const activeAddons = Object.values(FEATURE_REGISTRY).filter(
                      (f) => f.category === 'addon' && f.status === 'live' && !isOwnerInspecting && (f.key !== 'aiQuestionBank' || canManageExams)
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
            </div>
          ) : null}

          {/* TAB: STUDENTS */}
          {tab === 'students' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-black text-[var(--text-main)]">الطلاب والمجموعات</h2>
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-bold tabular-nums">
                    {(debouncedSearch || rosterFresh
                      ? filteredStudents.length
                      : filteringGroup
                        ? groupRoster && filteredStudents.length
                        : studentTotal
                    )?.toLocaleString('en-US') ?? '…'} طالب
                  </span>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="بحث بالاسم أو الموبايل..."
                    aria-label="بحث عن طالب"
                    className="w-full ps-9 pe-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-xs outline-none focus:border-[var(--accent-border)]"
                  />
                </div>
              </div>
              {canOfferGroups && selectedGroup !== 'الكل' ? (() => {
                const off = groupOfferings.find((o) => o.linkedGroupName === selectedGroup);
                const open = Boolean(off?.isOpenForEnrollment);
                return (
                  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] px-3 py-2 text-xs">
                    <span className="font-bold">«{selectedGroup}»</span>
                    <span className={open ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-slate-500'}>
                      {off ? (open ? 'معروضة للطلاب في صفحتك العامة' : 'غير معروضة للطلاب حاليًا') : 'غير معروضة — لم تُنشأ لها باقة اشتراك'}
                    </span>
                    <button
                      type="button"
                      disabled={offerBusy}
                      role="switch"
                      aria-checked={open}
                      onClick={() => void toggleGroupOffering(selectedGroup)}
                      className="ms-auto px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer accent-btn disabled:opacity-60"
                    >
                      {!off ? 'اعرضها للطلاب' : open ? 'إيقاف العرض' : 'تفعيل العرض'}
                    </button>
                  </div>
                );
              })() : null}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative max-w-full">
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 pe-6">
                    {['الكل', ...groups].map((g) => (
                      <button
                        key={g}
                        onClick={() => setSelectedGroup(g)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                          selectedGroup === g
                            ? 'accent-btn'
                            : 'glass-card'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                    {canManageStudents ? (
                      <button
                        type="button"
                        onClick={openNewGroup}
                        title="أضف أول طالب في مجموعة جديدة واكتب اسمها"
                        className="px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer border border-dashed border-[var(--accent-border)] text-[var(--accent)]"
                      >
                        + مجموعة جديدة
                      </button>
                    ) : null}
                  </div>
                </div>
                {canManageStudents ? (
                  <div className="flex gap-2 flex-wrap">
                    <button
                      type="button"
                      aria-pressed={showStopped}
                      onClick={() => setShowStopped((v) => !v)}
                      className={`px-4 py-2 rounded-xl text-xs font-bold ${showStopped ? 'accent-btn' : 'border border-[var(--glass-border)]'}`}
                    >
                      {showStopped ? 'رجوع للنشطين' : 'الموقوفين'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowImport(true)}
                      className="px-4 py-2 rounded-xl border border-[var(--accent-border)] text-[var(--accent)] text-xs font-bold"
                    >
                      استيراد من Excel
                    </button>
                    <button
                      onClick={() => void openAddStudent()}
                      className="px-4 py-2 rounded-xl accent-btn text-xs font-bold flex items-center gap-1.5"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>إضافة طالب جديد</span>
                    </button>
                  </div>
                ) : null}
              </div>

              {loadingStudents && allLoadedStudents.length === 0 ? (
                <div className="glass-card rounded-2xl p-5 space-y-3 animate-pulse">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="h-12 rounded-xl bg-[var(--glass-bg-soft)]" />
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
                <div className="glass-card rounded-2xl p-8 text-center space-y-3">
                  <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--accent-soft)] dark:bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center">
                    <Users className="w-6 h-6" />
                  </div>
                  <div className="font-black text-sm text-slate-900 dark:text-white">
                    {showStopped && !searchText.trim()
                      ? 'مفيش طلاب موقوفين'
                      : searchText.trim() || selectedGroup !== 'الكل'
                      ? 'لا توجد نتائج مطابقة للبحث أو المجموعة المختارة'
                      : 'لا يوجد طلاب مسجّلون بعد'}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {showStopped && !searchText.trim()
                      ? 'اللي توقفه بيظهر هنا بكل حضوره ودرجاته وإيصالاته، وتقدر ترجّعه في أي وقت.'
                      : searchText.trim() || selectedGroup !== 'الكل'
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
                      className="px-4 py-2 rounded-xl border border-[var(--glass-border)] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      إعادة ضبط البحث
                    </button>
                  ) : canManageStudents && !showStopped ? (
                    <button
                      type="button"
                      onClick={openNewStudent}
                      className="px-5 py-2.5 rounded-xl accent-btn text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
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
                    className="p-4 rounded-2xl glass-card space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div dir="auto" className="font-bold text-sm text-slate-900 dark:text-white truncate">
                          {stu.fullName}
                        </div>
                        <div dir="ltr" className="text-xs text-slate-500 dark:text-slate-400 text-end mt-0.5">
                          {stu.namesOnly ? '' : stu.guardianPhone || stu.phone || 'بدون هاتف'}
                        </div>
                      </div>
                      <span className="shrink-0 px-2.5 py-1 rounded-xl bg-[var(--accent-soft)] dark:bg-[var(--accent)]/15 text-[var(--accent)] text-xs font-black">
                        {stu.namesOnly ? '' : formatCurrency(stu.monthlyFee)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="px-2.5 py-1 rounded-lg bg-[var(--glass-bg-soft)] text-slate-700 dark:text-slate-300 font-bold">
                        {groupsLabel(stu)} · {stu.gradeLevel}
                      </span>
                      {stu.status === 'INACTIVE' ? <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-200 font-bold">موقوف</span> : null}
                      {!stu.studentUid ? <span className="px-2.5 py-1 rounded-lg bg-slate-500/15 text-slate-700 dark:text-slate-300 font-bold" title="الطالب عنده سجل عندك بس لسه ما فتحش حساب على المنصة">مش مربوط بحساب</span> : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--glass-border)] text-xs">
                      {studentRowActions(stu, 'mobile')}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop & Tablet Full Table */}
              <div className="hidden md:block glass-card rounded-2xl overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-[var(--glass-border)] text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">الطالب</th>
                      <th className="py-3 px-4">المجموعة</th>
                      <th className="py-3 px-4">الاشتراك</th>
                      <th className="py-3 px-4">إجراءات ومشاركة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--glass-border)]">
                    {filteredStudents.map((stu) => (
                      <tr key={stu.id}>
                        <td className="py-3 px-4">
                          <div dir="auto" className="font-bold text-sm">
                            {stu.fullName}
                            {stu.status === 'INACTIVE' ? <span className="ms-2 px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-200 text-[11px]">موقوف</span> : null}
                            {!stu.studentUid ? <span className="ms-2 px-2 py-0.5 rounded-lg bg-slate-500/15 text-slate-700 dark:text-slate-300 text-[11px]" title="عنده سجل عندك بس لسه ما فتحش حساب على المنصة">مش مربوط بحساب</span> : null}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {stu.namesOnly ? '' : stu.guardianPhone || stu.phone || 'بدون هاتف'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div>{groupsLabel(stu)}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{stu.gradeLevel}</div>
                        </td>
                        <td className="py-3 px-4 font-bold">{stu.namesOnly ? '—' : formatCurrency(stu.monthlyFee)}</td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {studentRowActions(stu, 'desktop')}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
              )}

              {hasMoreStudents && !filteringGroup && !rosterFresh && !showStopped ? (
                <button
                  onClick={handleLoadMoreStudents}
                  className="w-full py-2.5 rounded-xl glass-card text-xs font-bold text-[var(--accent)]"
                >
                  تحميل المزيد
                </button>
              ) : null}
            </div>
          ) : null}

          {/* TAB: ATTENDANCE */}
          {tab === 'attendance' ? (
            <div className="space-y-4">
              {loadingAllStudents && !fullRosterData ? (
                <div className="rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/50 px-3 py-2 text-xs font-bold text-[#1D4ED8] dark:text-[#60A5FA]">
                  {rosterPart?.length ? 'تقدر تبدأ التسجيل. باقي الطلاب بيتحملوا...' : 'جارٍ تحميل الطلاب...'}
                </div>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div>
                  <h2 className="text-lg font-black text-[var(--text-main)]">كشف الحضور السريع</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {dateKey === todayDateKey() ? 'تاريخ اليوم' : 'تاريخ الكشف'}: <span className="font-bold">{formatDateDMY(dateKey)}</span>
                  </p>
                </div>
              </div>
              <div className="p-4 rounded-2xl glass-card flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedGroup}
                    onChange={(e) => setSelectedGroup(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs font-bold outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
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
                    className="px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs font-bold outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
                  />
                  {!sheetReady ? (
                    <span className="px-3 py-1.5 rounded-full bg-[var(--glass-bg-soft)] text-[var(--text-muted)] text-xs font-bold" aria-busy="true">
                      جارٍ تحميل كشف اليوم…
                    </span>
                  ) : null}
                  <span className={`px-3 py-1.5 rounded-full bg-emerald-100 dark:bg-[var(--accent-soft)] text-emerald-700 dark:text-emerald-300 text-xs font-bold ${sheetReady ? '' : 'hidden'}`}>
                    حاضر: {attendanceCount('PRESENT')}
                  </span>
                  <span className={`px-3 py-1.5 rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 text-xs font-bold ${sheetReady ? '' : 'hidden'}`}>
                    متأخر: {attendanceCount('LATE')}
                  </span>
                  <span className={`px-3 py-1.5 rounded-full bg-sky-100 dark:bg-sky-500/15 text-sky-800 dark:text-sky-300 text-xs font-bold ${sheetReady ? '' : 'hidden'}`}>
                    بعذر: {attendanceCount('EXCUSED')}
                  </span>
                  <span className={`px-3 py-1.5 rounded-full bg-red-100 dark:bg-[#3D161E] text-red-700 dark:text-red-300 text-xs font-bold ${sheetReady ? '' : 'hidden'}`}>
                    غائب: {attendanceCount('ABSENT')}
                  </span>
                  <span className={`px-3 py-1.5 rounded-full bg-[var(--accent-soft)] dark:bg-[var(--accent)]/15 text-[var(--accent)] text-xs font-bold ${sheetReady ? '' : 'hidden'}`}>
                    إجمالي الطلاب: {attendanceStudents}
                    {attendanceRows.length > attendanceStudents ? ` (${attendanceRows.length} تسجيل في المجموعات)` : ''}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {namesOnly ? null : (
                  <button
                    type="button"
                    onClick={() => setAddonModal('digest')}
                    className="min-h-11 px-3 py-2 rounded-xl bg-[var(--accent)]/15 text-[var(--accent)] text-xs font-bold cursor-pointer"
                  >
                    ملخص يومي لولي الأمر
                  </button>
                  )}
                  {canScanQr && filteredStudents.length > 0 ? (
                    <button
                      type="button"
                      disabled={bulkBusy || !sheetReady || !fullRosterData}
                      onClick={async () => {
                        setBulkBusy(true);
                        try {
                          const res = await recordBulkAttendanceBatch({
                            teacherId: workspaceTeacherId,
                            students: attendanceRows.filter((s) => s.status !== 'INACTIVE'),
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
                            res.failed > 0
                              ? `اتسجل ${res.updated} طالب، و${res.failed} لسه: ${userMessage(res.error, 'الحفظ وقف')}. اضغط الزرار تاني يكمّل الباقي.`
                              : res.updated > 0
                              ? `تم تحضير ${res.updated} طالب دفعة واحدة (${res.skipped} مسجل مسبقاً)`
                              : 'جميع الطلاب المعروضين مسجّل حضورهم بالفعل'
                          );
                        } catch (e) {
                          showToast(userMessage(e, 'الحضور الجماعي ما اتسجلش. حاول مرة أخرى.'));
                        } finally {
                          setBulkBusy(false);
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-[var(--accent-soft)] text-emerald-700 dark:text-emerald-300 text-xs font-bold border border-emerald-200 dark:border-emerald-800/50 disabled:opacity-50 cursor-pointer"
                    >
                      {bulkBusy ? 'جارٍ الحفظ...' : 'حضور جماعي (الكل حاضر)'}
                    </button>
                  ) : null}
                  {canScanQr ? (
                    <button
                      onClick={() => openScanner(dateKey)}
                      className="px-3.5 py-2 rounded-xl accent-btn text-xs font-bold flex items-center gap-1.5"
                    >
                      <QrCode className="w-4 h-4" />
                      <span>قراءة QR بالكاميرا</span>
                    </button>
                  ) : null}
                  {!isAssistant ? (
                  <button
                    onClick={async () => {
                      const rows = await studentsForExport();
                      exportXlsx(
                        `attendance_${dateKey}.xlsx`,
                        ['الطالب', 'المجموعة', 'الحالة', 'وقت الحضور', 'وقت الانصراف'],
                        groupRows(rows, selectedGroup).map((s) => {
                          const e = attendanceSlot(attendanceSession, s).entry;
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
                    className="px-3 py-2 rounded-xl border border-[var(--glass-border)] text-xs font-bold flex items-center gap-1"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    <span>Excel</span>
                  </button>
                  ) : null}
                  <button
                    onClick={async () => {
                      const rows = await studentsForExport();
                      const ar: Record<string, string> = { PRESENT: 'حاضر', LATE: 'متأخر', ABSENT: 'غائب', EXCUSED: 'بعذر' };
                      printTable(
                        'كشف الحضور والغياب',
                        ['الطالب', 'المجموعة', 'الحالة', 'وقت الحضور', 'وقت الانصراف'],
                        groupRows(rows, selectedGroup).map((s) => {
                          const e = attendanceSlot(attendanceSession, s).entry;
                          return [s.fullName, s.groupName, e ? ar[e.status] || e.status : 'غير مسجل', e?.checkInTime || '-', e?.checkOutTime || '-'];
                        }),
                        `التاريخ: ${dateKey}`
                      );
                    }}
                    className="px-3 py-2 rounded-xl border border-[var(--glass-border)] text-xs font-bold flex items-center gap-1"
                  >
                    <Printer className="w-4 h-4" />
                    <span>PDF</span>
                  </button>
                </div>
              </div>

              {daySessions.length ? (
                <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="حصص اليوم">
                  {daySessions.map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      disabled={s.cancelled}
                      aria-pressed={selectedGroup === s.groupName}
                      onClick={() => setSelectedGroup(selectedGroup === s.groupName ? 'الكل' : s.groupName)}
                      className={`min-h-11 px-3.5 py-2 rounded-xl text-xs text-start whitespace-nowrap cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${selectedGroup === s.groupName ? 'accent-btn' : 'glass-card'}`}
                    >
                      <b className={`block ${s.cancelled ? 'line-through' : ''}`}>{s.groupName}{s.time ? ` • ${s.time}` : ''}</b>
                      <span>{s.cancelled ? 'اتلغت' : s.recorded ? `اتسجل ${s.recorded}` : 'لسه ما اتسجلتش'}{s.extra ? ' • تعويضية' : ''}</span>
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="space-y-2.5">
                {attendanceRows.map((stu) => {
                  const entry = sheetReady ? attendanceSlot(attendanceSession, stu).entry : undefined;
                  const paid = chargesFor(stu).every((c) => c.status === 'PAID');
                  const setStatus = async (status: AttendanceStatus) => {
                    if (!canScanQr || !sheetReady) return;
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
                      key={stu.rowKey}
                      className="p-4 rounded-2xl glass-card flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">{stu.fullName}</span>
                          {canManageSubscriptions && subsLoaded ? <span
                            className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                              paid
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-[var(--accent-soft)] dark:text-emerald-300'
                                : 'bg-red-100 text-red-700 dark:bg-[#3D161E] dark:text-red-300'
                            }`}
                          >
                            {paid ? 'مدفوع' : 'غير مدفوع'}
                          </span> : null}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {stu.groupName}
                          {entry?.checkInTime ? ` • دخول: ${entry.checkInTime}` : ''}
                          {entry?.checkOutTime ? ` • انصراف: ${entry.checkOutTime}` : ''}
                          {entry?.prevStatus ? <span className="text-amber-700 dark:text-amber-300"> • اتعدّل من {ATT_AR[entry.prevStatus]}</span> : null}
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
                            disabled={!canScanQr || !sheetReady}
                            onClick={() => setStatus(st)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                              entry?.status === st
                                ? st === 'ABSENT'
                                  ? 'bg-red-600 text-white'
                                  : st === 'LATE'
                                  ? 'bg-amber-500 text-white'
                                  : st === 'EXCUSED'
                                  ? 'bg-sky-600 text-white'
                                  : 'accent-btn'
                                : 'bg-[var(--glass-bg-soft)] text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                        {entry?.status === 'ABSENT' && !stu.namesOnly ? (
                          <button
                            onClick={() => {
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
                            }}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#15803D] text-white flex items-center gap-1"
                            title="إرسال تنبيه غياب لولي الأمر عبر واتساب"
                          >
                            <span>تنبيه غياب واتساب</span>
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
              {moneyTabsBar}
              {loadingAllStudents && !fullRosterData ? (
                <div className="rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/50 px-3 py-2 text-xs font-bold text-[#1D4ED8] dark:text-[#60A5FA]">
                  جاري تحميل جميع الطلاب لتسجيل المدفوعات...
                </div>
              ) : null}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-5 p-5 rounded-2xl glass-card flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div>
                      <span className="text-xs font-bold text-slate-500 dark:text-slate-400">شهر المحاسبة</span>
                      <div className="text-xs font-black text-[var(--accent)] mt-0.5">{formatMonthYearAr(monthKey)}</div>
                    </div>
                    <input
                      type="month"
                      value={monthKey}
                      onChange={(e) => setMonthKey(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs font-bold outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {([
                      ['ALL', 'الكل'],
                      ['UNPAID', 'غير مدفوع'],
                      ['PAID', 'المدفوعون'],
                      ['OVERDUE', 'متأخرات شهور فاتت'],
                      ['TODAY', 'تحصيل اليوم'],
                      ['CANCELLED', 'دفعات ملغية'],
                    ] as const).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setSubStatusFilter(id);
                          try {
                            const url = id === 'ALL' ? '/subscriptions' : `/subscriptions?filter=${id.toLowerCase()}`;
                            window.history.replaceState({ tab: 'subscriptions' }, '', url);
                          } catch {
                            // ignore
                          }
                        }}
                        className={`px-3 py-1 rounded-full text-[11px] font-bold transition cursor-pointer ${
                          subStatusFilter === id
                            ? 'accent-btn'
                            : 'bg-[var(--glass-bg-soft)] text-slate-600 dark:text-slate-300 border border-[var(--glass-border)]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl bg-[var(--glass-bg-soft)]">
                      <div className="text-xs text-slate-500 dark:text-slate-400">إجمالي المحصل</div>
                      <div className="text-xl font-black text-[var(--accent)] mt-1">
                        {formatCurrency(totalCollected)}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[var(--glass-bg-soft)]">
                      <div className="text-xs text-slate-500 dark:text-slate-400">لسه ما اتدفعش</div>
                      <div className="text-xl font-black text-red-500 mt-1">
                        {formatCurrency(remainingDue)}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2 mt-4">
                    {!isAssistant ? (
                    <button
                      onClick={async () => {
                        const rows = await studentsForExport();
                        exportXlsx(
                          `subscriptions_${monthKey}.xlsx`,
                          ['الطالب', 'المجموعة', 'قيمة الاشتراك', 'الخصم', 'المطلوب', 'الحالة', 'رقم الإيصال', 'تاريخ الدفع'],
                          rows.flatMap((s) =>
                            chargesFor(s).map((c) => [
                              s.fullName,
                              groupsLabel(s),
                              c.originalAmount ?? c.amount,
                              c.discount ?? 0,
                              c.amount,
                              c.status === 'PAID' ? 'مدفوع' : 'غير مدفوع',
                              c.receiptNumber || '-',
                              c.paidDateLabel || '-',
                            ])
                          )
                        );
                      }}
                      className="flex-1 py-2 rounded-xl border border-[var(--glass-border)] text-xs font-bold flex items-center justify-center gap-1"
                    >
                      <span>تصدير Excel</span>
                    </button>
                    ) : null}
                    <button
                      onClick={async () => {
                        const rows = await studentsForExport();
                        printTable(
                          'تقرير الاشتراكات',
                          ['الطالب', 'المجموعة', 'المطلوب', 'الحالة', 'رقم الإيصال'],
                          rows.flatMap((s) =>
                            chargesFor(s).map((c) => [
                              s.fullName,
                              groupsLabel(s),
                              c.amount,
                              c.status === 'PAID' ? 'مدفوع' : 'غير مدفوع',
                              c.receiptNumber || '-',
                            ])
                          ),
                          `الشهر: ${monthKey}`
                        );
                      }}
                      className="flex-1 py-2 rounded-xl border border-[var(--glass-border)] text-xs font-bold flex items-center justify-center gap-1"
                    >
                      <span>طباعة / PDF</span>
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7 p-5 rounded-2xl bg-[var(--glass-bg)] backdrop-blur-xl border border-slate-200 dark:border-[var(--accent-border)]/40 flex items-center justify-around">
                  <div className="w-40 h-40">
                    <Suspense fallback={null}>
                      <CollectionPie totalCollected={totalCollected} remainingDue={remainingDue} isDark={isDark} />
                    </Suspense>
                  </div>
                  <div className="text-center">
                    <div className="text-3xl font-black text-[var(--accent)]">
                      {collectionPct}%
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">نسبة تحصيل شهر {monthKey}</div>
                  </div>
                </div>
              </div>

              {subStatusFilter === 'TODAY' ? (
                <DailyCollection teacherId={workspaceTeacherId} />
              ) : subStatusFilter === 'CANCELLED' ? (
                <div className="space-y-2.5">
                  {cancelledError ? (
                    <p role="alert" className="text-xs font-bold text-red-600 text-center py-6">تعذر تحميل الدفعات الملغية. حاول مرة أخرى.</p>
                  ) : loadingCancelled && !cancelledPayments ? (
                    <p className="text-xs text-slate-500 text-center py-6" aria-busy="true">جارٍ تحميل الدفعات الملغية...</p>
                  ) : !cancelledPayments?.length ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-6">لا توجد دفعات ملغية في {formatMonthYearAr(monthKey)}.</p>
                  ) : null}
                  {cancelledPayments?.map((pay) => (
                    <div key={pay.id} className="p-4 rounded-2xl glass-card flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm">{pay.studentName}</span>
                          <span className="text-[11px] px-2.5 py-0.5 rounded-full font-bold bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200">ملغية</span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {pay.groupName} • اتدفعت {formatDateDMY(pay.paidDate)} • اتلغت {pay.cancelledAt ? formatDateDMY(pay.cancelledAt) : '-'} • <span dir="ltr">{pay.receiptNumber}</span>
                        </div>
                        <div dir="auto" className="text-xs font-bold break-words">سبب الإلغاء: {pay.cancelReason || 'غير مكتوب'}</div>
                      </div>
                      <span className="font-black tabular-nums line-through text-slate-500">{formatCurrency(pay.amount)}</span>
                    </div>
                  ))}
                </div>
              ) : loadingStudents || (loadingSubs && !monthSubs.length) || (loadingAllStudents && !fullRosterData) ? (
                <div className="space-y-2.5 animate-pulse">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="h-20 rounded-2xl glass-card"
                    />
                  ))}
                </div>
              ) : filteredStudents.length === 0 ? (
                <div className="p-8 rounded-2xl glass-card text-center space-y-3">
                  <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--accent-soft)] dark:bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center">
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
                      className="px-5 py-2.5 rounded-xl accent-btn text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>إضافة طالب جديد</span>
                    </button>
                  ) : null}
                </div>
              ) : (
              <div className="space-y-2.5">
                {subStatusFilter === 'OVERDUE' && loadingOverdue && !overdueCharges ? (
                  <p className="text-xs text-slate-500 text-center py-6" aria-busy="true">جارٍ تحميل المتأخرات...</p>
                ) : overdueError && subStatusFilter === 'OVERDUE' ? (
                  <p role="alert" className="text-xs font-bold text-red-600 text-center py-6">تعذر تحميل المتأخرات. حاول مرة أخرى.</p>
                ) : moneyRows.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-6">
                    {subStatusFilter === 'OVERDUE' ? 'لا توجد متأخرات من شهور فاتت.' : 'لا توجد اشتراكات في هذه القائمة.'}
                  </p>
                ) : null}
                {moneyRows.map(({ stu, charge }) => {
                  const isPaid = charge.status === 'PAID';
                  return (
                    <div
                      key={charge.id}
                      className="p-4 rounded-2xl glass-card flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">{stu.fullName}</span>
                          <span
                            className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold ${
                              isPaid
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-[var(--accent-soft)] dark:text-emerald-300'
                                : 'bg-red-100 text-red-700 dark:bg-[#3D161E] dark:text-red-300'
                            }`}
                          >
                            {isPaid ? 'مدفوع' : 'غير مدفوع'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {groupsLabel(stu)}
                          {subStatusFilter === 'OVERDUE' ? ` • ${formatMonthYearAr(charge.monthKey)}` : ''} • المطلوب: {formatCurrency(charge.amount)}
                          {charge.discount ? ` (بعد خصم ${formatCurrency(charge.discount)})` : ''}
                          {charge.receiptNumber ? <span dir="ltr"> • {charge.receiptNumber}</span> : null}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() =>
                            isPaid
                              ? sendReceipt(stu, charge)
                              : openWhatsApp(
                                  stu.guardianPhone || stu.phone,
                                  paymentReminderMessage({ studentName: stu.fullName, monthKey: charge.monthKey, amount: charge.amount, code: stu.joinCode })
                                )
                          }
                          className="px-3 py-2 rounded-xl bg-[#15803D] text-white text-xs font-bold flex items-center gap-1"
                        >
                          <span>{isPaid ? 'إيصال واتساب' : 'تذكير واتساب'}</span>
                        </button>
                        <button
                          onClick={() => void openPayment(stu, charge)}
                          className="px-3.5 py-2 rounded-xl accent-btn text-xs font-bold"
                        >
                          {isPaid ? 'الإيصال' : 'تسجيل الدفع'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              )}
            </div>
          ) : null}

          {/* TAB: ACTIVITY LOG */}
          {tab === 'activity' && !isAssistant ? <ActivityLogSection teacherId={workspaceTeacherId} /> : null}

          {/* TAB: ASSISTANTS */}
          {tab === 'assistants' && canManageAssistants ? (
            <AssistantsSection
              teacherId={workspaceTeacherId}
              teacherName={workspaceTeacherName}
              loaded={Boolean(assistantsData)}
              staff={assistantsData?.staff || []}
              invites={assistantsData?.invites || []}
              onChanged={() => {
                void qc.invalidateQueries({ queryKey: ['ws-assistants'] });
                void planUsage.invalidate();
              }}
              onToast={showToast}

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
              students={activeStudents}
              roster={rosterFresh ? fullRosterData : null}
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
          {tab === 'academics' && canManageExams && !qbOpen ? (
            <div className="space-y-5">
            {academicsTabsBar}
            <div className="space-y-4">
            <SessionsBoard teacherId={workspaceTeacherId} groups={groups} canEdit={canManageExams} />
            <AcademicsSection
              teacherId={workspaceTeacherId}
              teacherName={workspaceTeacherName}
              students={activeStudents}
              exams={exams}
              schedules={schedules}
              schedulesLoaded={schedulesLoaded}
              materials={materials}
              materialsLoaded={materialsLoaded}
              canEdit={canManageExams}
              canEditMaterials={canManageStudents || canSendGroupMessages}
              canDelete={!isAssistant}
              hasMoreExams={hasMoreExams}
              onLoadMoreExams={async () => {
                if (!examsCursor) return;
                const page = await fetchExamsPage(workspaceTeacherId, examsCursor, 25);
                setExtraExams((prev) => [...prev, ...page.items]);
                setExamsCursor(page.lastVisible);
                setHasMoreExams(page.hasMore);
              }}
              onRefresh={(what) => {
                // only the list that changed is read again
                void qc.invalidateQueries({ queryKey: [`ws-${what}`] });
                if (what === 'exams') void qc.invalidateQueries({ queryKey: ['dash-exams'] });
              }}
            />
            </div>
            </div>
          ) : null}

          {/* TAB: FINANCE (Teacher/Owner ONLY) */}
          {tab === 'finance' && canViewFinance ? (
            <div className="space-y-5">
            {moneyTabsBar}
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
            </div>
          ) : null}

          {tab === 'paymentReview' && canReviewPayments ? (
            <Suspense fallback={<div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">جارٍ التحميل...</div>}>
              <PaymentReviewSection
                teacherId={workspaceTeacherId}
                groups={groups.filter((g) => g !== 'الكل')}
                isTeacher={!isAssistant}
                readOnly={isOwnerInspecting}
                onToast={showToast}
                onOpenSettings={() => setTab('paymentMethods')}
              />
            </Suspense>
          ) : null}

          {(tab === 'paymentMethods' || tab === 'platformBill') && !isAssistant ? (
            <div className="space-y-5">
              {moneyTabsBar}
              <Suspense fallback={<div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">جارٍ التحميل...</div>}>
                {tab === 'paymentMethods' ? (
                  <PaymentMethodsSection teacherId={workspaceTeacherId} readOnly={isOwnerInspecting} onToast={showToast} />
                ) : (
                  <PlatformBillSection teacherId={workspaceTeacherId} readOnly={isOwnerInspecting} onToast={showToast} />
                )}
              </Suspense>
            </div>
          ) : null}

          {tab === 'settings' ? (
            <section className="space-y-4">
              <div className="flex items-center gap-3 mb-2">
                <span className="w-11 h-11 rounded-2xl accent-btn flex items-center justify-center shrink-0">
                  <Settings className="w-5 h-5" />
                </span>
                <div>
                  <h2 className="text-xl font-black text-[var(--text-main)]">الإعدادات</h2>
                  <p className="text-xs text-[var(--text-muted)]">بياناتي، المظهر، هوية المركز، وتثبيت التطبيق والإشعارات</p>
                </div>
              </div>

              {!isOwnerInspecting ? (
                <Suspense fallback={null}>
                  <AccountSettingsCard
                    profile={profile}
                    email={userEmail}
                    showPlatformFee={!isAssistant}
                    onShowWelcome={isAssistant ? undefined : () => { setShowWelcome(true); setTab('dashboard'); }}
                    notify={showToast}
                  />
                </Suspense>
              ) : null}

              {/* Theme mode */}
              <div className="p-5 rounded-[26px] glass-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-black text-sm text-[var(--text-main)]">المظهر والثيم</div>
                  <p className="text-xs text-[var(--text-muted)]">
                    {isDark ? 'الوضع الداكن مفعّل على هذا الجهاز.' : 'الوضع الفاتح هو الأساسي.'}
                  </p>
                </div>
                <div
                  role="group"
                  aria-label="وضع المظهر"
                  className="glass-soft inline-flex items-center gap-1 p-1 rounded-full self-start sm:self-auto"
                >
                  {(
                    [
                      { id: 'light', label: 'فاتح', icon: Sun },
                      { id: 'dark', label: 'داكن', icon: Moon },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => {
                    const active = (id === 'dark') === isDark;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          if (!active) onToggleDark();
                        }}
                        className={`min-h-10 px-4 rounded-full text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                          active
                            ? 'accent-btn'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--glass-bg-soft)]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Center Branding */}
              {!isAssistant && !isOwnerInspecting ? (
                <div className="p-5 rounded-[26px] glass-card flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={centerLogo}
                      alt={centerTitle}
                      className="w-12 h-12 rounded-2xl object-contain bg-[var(--glass-bg-soft)] border border-[var(--glass-border)] p-1 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-black text-sm text-[var(--text-main)] truncate">
                        هوية المركز: {centerTitle}
                      </div>
                      <div className="text-xs text-[var(--text-muted)]">
                        الشعار واسم المركز يظهران في القوائم وكروت الطلاب
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAddonModal('branding')}
                    className="min-h-11 px-5 py-2.5 rounded-full accent-btn text-xs font-black cursor-pointer transition"
                  >
                    تخصيص الشعار والاسم
                  </button>
                </div>
              ) : null}

              {/* Install App & Notifications (moved from sidebar) */}
              <div className="p-5 rounded-[26px] glass-card flex items-center justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent)] flex items-center justify-center shrink-0">
                    <QrCode className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-black text-sm text-[var(--text-main)]">تثبيت التطبيق والإشعارات</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      ثبّت المنصة كتطبيق على جهازك وفعّل إشعارات المتابعة الفورية
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInstallGuideOpen(true)}
                  className="min-h-11 px-5 py-2.5 rounded-full accent-btn text-xs font-black cursor-pointer transition"
                >
                  فتح الدليل والإعداد
                </button>
              </div>
            </section>
          ) : null}


          {/* Question bank + smart exams (aiQuestionBank add-on) live inside "الامتحانات والأداء" */}
          {tab === 'academics' && canManageExams && qbOpen ? (
            <div className="space-y-5">
              {academicsTabsBar}
              <Suspense fallback={<div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">جارٍ التحميل...</div>}>
                <QuestionBankSection
                  teacherId={workspaceTeacherId}
                  teacherName={workspaceTeacherName}
                  subject={workspaceSubject || ''}
                  groups={groups.filter((g) => g !== 'الكل')}
                  centerName={branding?.centerName}
                  centerLogo={branding?.logoDataUrl}
                  canWrite={canManageExams}
                  onToast={showToast}
                />
              </Suspense>
            </div>
          ) : null}

          {/* TAB: SUPPORT */}
          {tab === 'lessons' && canManageLessons ? (
            <Suspense fallback={<div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">جارٍ التحميل...</div>}>
              <OnlineLessonsSection
                teacherId={workspaceTeacherId}
                groupNames={groups}
                canDelete={!isAssistant}
              />
            </Suspense>
          ) : null}

          {tab === 'marketplace' && canManageRequests ? (
            <Suspense fallback={<div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">جارٍ التحميل...</div>}>
              <MarketplaceTeacherSection
                teacherId={workspaceTeacherId}
                teacherName={workspaceTeacherName}
                defaultSubject={workspaceSubject || ''}
                isAssistant={isAssistant}
                existingGroups={groups.filter((g) => g !== 'الكل')}
                initialOfferGroup={offerGroupDraft}
                onInitialOfferHandled={() => setOfferGroupDraft(null)}
                onApproved={async (studentId) => {
                  const next = studentId ? await fetchStudentById(workspaceTeacherId, studentId, cryptoKey).catch(() => null) : null;
                  if (next) storeStudent(next);
                  else void qc.resetQueries({ queryKey: ['ws-students-all', workspaceTeacherId] });
                  for (const key of ['ws-count', 'ws-day-payments']) void qc.invalidateQueries({ queryKey: [key] });
                  void planUsage.invalidate();
                }}
              />
            </Suspense>
          ) : null}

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
            subscriptions: 'المدفوعات',
            assistants: 'المساعدين',
            announcements: 'الرسائل',
            academics: 'الامتحانات',
            finance: 'الأرباح',

            support: 'الدعم',
            settings: 'الإعدادات',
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
                <div className="no-print lg:hidden fixed inset-0 z-40 bg-black/50" onClick={() => setMoreOpen(false)}>
                  <div
                    className="absolute bottom-0 inset-x-0 bg-[var(--glass-bg)] backdrop-blur-xl rounded-t-3xl p-5 pb-8 space-y-4 border-t border-[var(--glass-border)]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <DialogGuard onClose={() => setMoreOpen(false)} label="القائمة" />
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <img src={centerLogo} alt="" className="w-9 h-9 rounded-xl object-contain" />
                        <div>
                          <div className="font-black text-sm">{withTitle(workspaceTeacherName)}</div>
                          <div className="text-[11px] text-slate-500">{workspaceSubject || branding?.centerName || 'منصة NexoraEdu'}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMoreOpen(false)}
                        aria-label="إغلاق القائمة"
                        className="min-w-10 min-h-10 flex items-center justify-center rounded-xl bg-[var(--glass-bg-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 cursor-pointer"
                      >
                        <CloseIcon className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      {rest.map((item) => (
                        <button
                          key={item.id}
                          onClick={() => goTab(item.id)}
                          className={`relative flex flex-col items-center gap-2 py-4 rounded-2xl text-[11px] font-bold ${
                            tab === item.id
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)] dark:bg-[var(--accent)]/15 dark:text-[var(--accent)]'
                              : 'bg-[var(--glass-bg-soft)] text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <span className="[&>svg]:w-6 [&>svg]:h-6">{item.icon}</span>
                          <span className="text-center leading-tight px-1">{item.label}</span>
                          <NavBadge n={item.badge} />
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

              <nav className="no-print lg:hidden fixed bottom-3 inset-x-3 z-30 rounded-full glass-strong px-2 py-1.5 flex items-center justify-around gap-1">
                {primary.slice(0, 2).map((item) => {
                  const active = isNavActive(item.id);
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
                    onClick={() => openScanner(tab === 'attendance' ? dateKey : null)}
                    className="accent-btn w-13 h-13 -mt-6 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition active:scale-95"
                  >
                    <QrCode className="w-6 h-6" />
                  </button>
                ) : null}
                {primary.slice(2, 3).map((item) => {
                  const active = isNavActive(item.id);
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
          dateKey={scanDate ?? today}
          isToday={scanDate === null}
          onScanSuccess={handleQrScan}
          onClose={() => setShowQrModal(false)}
        />
        </Suspense>
      ) : null}

      {showImport ? (
        <StudentImportModal
          loadRoster={() => fetchAllStudents(workspaceTeacherId, cryptoKey)}
          onImport={importStudents}
          brand={branding}
          onOpenCard={setCardTarget}
          onClose={() => setShowImport(false)}
        />
      ) : null}

      {choosingAdd ? (
        <AddStudentChooser
          teacherId={workspaceTeacherId}
          cryptoKey={cryptoKey}
          onNew={openNewStudent}
          onPlatform={openNewStudent}
          onExisting={(s) => {
            setChoosingAdd(false);
            if (s.status === 'INACTIVE') setDetailStudent(s);
            else setGroupsTarget(s);
          }}
          onClose={() => setChoosingAdd(false)}
        />
      ) : null}

      {detailStudent ? (
        <Suspense fallback={null}>
          <StudentDetailPanel
            student={detailStudent}
            actions={studentPanelActions(detailStudent)}
            onPrint={(c) => printReceipt(receiptOf(detailStudent, c))}
            onClose={() => setDetailStudent(null)}
          />
        </Suspense>
      ) : null}

      {studentFormTarget !== undefined ? (
        <StudentFormModal
          initialStudent={studentFormTarget}
          startNewGroup={startNewGroup}
          existingGroups={groups}
          keyMissing={!cryptoKey}
          onCreateGroup={async (name) => {
            await createGroup(workspaceTeacherId, name);
            await qc.invalidateQueries({ queryKey: ['ws-groups'] });
            setSelectedGroup('الكل');
            showToast(`تم إنشاء مجموعة ${name}`);
          }}
          onSave={async (data) => {
            const nextGroups = new Set(groups);
            if (data.groupName.trim()) nextGroups.add(data.groupName.trim());
            let added: Student | null = null;
            const saved = await createOrUpdateStudent({
              teacherId: workspaceTeacherId,
              teacherName: workspaceTeacherName,
              subject: workspaceSubject || undefined,
              cryptoKey,
              existing: studentFormTarget,
              ...data,
              nextGroupsCount: nextGroups.size,
              onCreated: (s) => {
                added = { ...s, notes: data.notes?.trim() || null, createdAt: new Date() } as Student;
                setReadySent({ guardian: false, student: false });
                setReadyStudent(s);
              },
            });
            if (!saved) {
              showToast('لا توجد تغييرات لحفظها');
              return;
            }
            const changed: Student | null = studentFormTarget
              ? {
                  ...studentFormTarget,
                  fullName: data.fullName.trim(),
                  gradeLevel: data.gradeLevel.trim(),
                  groupName: data.groupName.trim(),
                  phone: data.phone?.trim() || (isMasked(studentFormTarget.phone) ? studentFormTarget.phone : null),
                  guardianPhone: data.guardianPhone?.trim() || (isMasked(studentFormTarget.guardianPhone) ? studentFormTarget.guardianPhone : null),
                  monthlyFee: data.monthlyFee,
                  notes: data.notes?.trim() || (isMasked(studentFormTarget.notes) ? studentFormTarget.notes : null),
                }
              : added;
            if (changed) {
              // editing the group in this form moves the student out of the main group; the other groups stay
              const names = Array.from(new Set([changed.groupName, ...namesOf(changed).slice(studentFormTarget ? 1 : 0)].filter(Boolean)));
              const groupIds = await Promise.all(names.map((n) => groupIdFor(workspaceTeacherId, n)));
              storeStudent({ ...changed, groupNames: names, groupIds });
            }
            await Promise.all([
              qc.invalidateQueries({ queryKey: ['ws-count'] }),
              qc.invalidateQueries({ queryKey: ['ws-agg'] }),
              planUsage.invalidate(),
            ]);
            showToast(studentFormTarget ? 'تم تحديث بيانات الطالب' : 'تمت إضافة الطالب وتوليد الأكواد');
          }}
          onClose={() => setStudentFormTarget(undefined)}
        />
      ) : null}

      {addonModal === 'branding' ? (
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
      {addonModal === 'digest' ? (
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
          onOpenCard={() => setCardTarget(readyStudent)}
          onCopyLink={() => void copyPortalLinkFor(readyStudent)}
          onInviteStudent={() => void sendInvite(readyStudent, false)}
          onInviteGuardian={() => void sendInvite(readyStudent, true)}
          onAddAnother={() => {
            setReadyStudent(null);
            openNewStudent();
          }}
          onClose={() => setReadyStudent(null)}
        />
      ) : null}


      {paymentTarget ? (
        <PaymentModal
          key={`${paymentTarget.charge.id}-${paymentTarget.charge.status}-${paymentTarget.charge.amount}`}
          student={paymentTarget.student}
          charge={paymentTarget.charge}
          onPay={async (input) => {
            const c = paymentTarget.charge;
            const r = await payCharge(c, input);
            storeCharge({
              ...c,
              id: r.chargeId,
              status: 'PAID',
              originalAmount: r.originalAmount,
              discount: r.discount,
              discountReason: r.discountReason,
              amount: r.amount,
              paidAmount: r.amount + (c.priorPaid ?? 0),
              paymentMethod: r.method,
              paidDateLabel: r.paidDate,
              paymentId: r.paymentId,
              receiptNumber: r.receiptNumber,
              notes: input.notes || null,
            });
            showToast(`تم تسجيل الدفع بالكامل، إيصال رقم ${r.receiptNumber}`);
          }}
          onSaveDiscount={async (discount, reason) => {
            const c = paymentTarget.charge;
            const r = await setChargeDiscount(c, discount, reason);
            storeCharge({ ...c, id: r.chargeId, originalAmount: r.originalAmount, discount: r.discount, discountReason: r.discountReason, amount: r.amount });
            showToast('تم حفظ الخصم');
          }}
          onCancelPayment={async (reason) => {
            const c = paymentTarget.charge;
            await cancelPayment(c.paymentId as string, reason);
            storeCharge({ ...c, status: 'UNPAID', paidAmount: c.priorPaid ?? 0, paymentMethod: null, paidDateLabel: null, paymentId: null, receiptNumber: null });
            void qc.invalidateQueries({ queryKey: ['ws-cancelled-payments'] });
            showToast('تم إلغاء الدفعة ورجع الاشتراك غير مدفوع');
          }}
          onPrint={() => printReceipt(receiptOf(paymentTarget.student, paymentTarget.charge))}
          onWhatsApp={() => sendReceipt(paymentTarget.student, paymentTarget.charge)}
          onClose={() => setPaymentTarget(null)}
        />
      ) : null}

      {groupsTarget ? (
        <StudentGroupsModal
          student={groupsTarget}
          groups={groups}
          onChanged={(next, message) => {
            storeStudent({ ...groupsTarget, groupName: next.groupName, groupIds: next.groupIds, groupNames: next.groupNames });
            showToast(message);
          }}
          onClose={() => setGroupsTarget(null)}
        />
      ) : null}

      {cardTarget ? (
        <StudentCardModal
          student={cardTarget}
          brand={branding}
          onInvite={canManageStudents ? () => void sendInvite(cardTarget, false) : undefined}
          onClose={() => setCardTarget(null)}
        />
      ) : null}

      {stopTarget ? (
        <ConfirmDialog
          title={stopTarget.status === 'INACTIVE' ? 'رجوع الطالب' : 'إيقاف الطالب'}
          message={
            stopTarget.status === 'INACTIVE'
              ? `"${stopTarget.fullName}" هيرجع لقوائمك ومجموعاته بنفس البطاقة، ويتحسب له اشتراك الشهر الحالي لو لسه ما اتحسبش.`
              : `"${stopTarget.fullName}" هيقف عندك بس، ومش هيتحسب له اشتراك من الشهر الجاي. اشتراك الشهر الحالي بيفضل زي ما هو (تقدر تعمله خصم)، والحضور والدرجات والإيصالات محفوظة. مدرسينه التانيين وبطاقته مش هيتأثروا. لو قصدك تلغي دفعة اتسجلت غلط، ده من شاشة «المدفوعات».`
          }
          confirmLabel={stopTarget.status === 'INACTIVE' ? 'رجوع الطالب' : 'إيقاف الطالب'}
          tone={stopTarget.status === 'INACTIVE' ? undefined : 'danger'}
          busy={stopping}
          onConfirm={async () => {
            const active = stopTarget.status === 'INACTIVE';
            setStopping(true);
            try {
              const r = await setStudentStatus(stopTarget.id, active);
              storeStudent({ ...stopTarget, status: r.status });
              void qc.invalidateQueries({ queryKey: ['ws-count'] });
              void planUsage.invalidate();
              // the list of stopped students would hide the one who just came back
              if (active) setShowStopped(false);
              setStopTarget(null);
              showToast(active ? 'الطالب رجع نشط' : 'تم إيقاف الطالب، وكل بياناته محفوظة');
            } catch (err) {
              showToast(userMessage(err, 'تعذر تغيير حالة الطالب'));
            } finally {
              setStopping(false);
            }
          }}
          onClose={() => setStopTarget(null)}
        />
      ) : null}

      {feeTarget ? (
        <FeeModal
          student={feeTarget}
          onChanged={(monthlyFee, message) => {
            storeStudent({ ...feeTarget, monthlyFee });
            void refreshCharges(feeTarget.id, currentMonthKey()).catch(() => undefined);
            setFeeTarget(null);
            showToast(message);
          }}
          onClose={() => setFeeTarget(null)}
        />
      ) : null}

      {groupPick ? (
        <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-label="اختيار المجموعة" className="w-full max-w-sm glass-card rounded-3xl p-5 space-y-3">
            <DialogGuard onClose={() => groupPick.done(null)} />
            <h3 className="font-black text-base">{groupPick.student.fullName} في أكتر من مجموعة</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">سجّل حضور أنهي مجموعة؟</p>
            {groupPick.groups.map((g) => (
              <button key={g.id} type="button" onClick={() => groupPick.done(g)} className="w-full min-h-11 rounded-xl accent-btn font-bold text-sm cursor-pointer">
                {g.name}
              </button>
            ))}
            <button type="button" onClick={() => groupPick.done(null)} className="w-full min-h-11 rounded-xl border border-[var(--glass-border)] font-bold text-sm cursor-pointer">
              رجوع
            </button>
          </div>
        </div>
      ) : null}

      {unlinkTarget ? (
        <ConfirmDialog
          title={unlinkTarget.kind === 'STUDENT' ? 'فصل حساب الطالب' : 'فصل حسابات أولياء الأمور'}
          message={`الحساب المربوط ببيانات "${unlinkTarget.student.fullName}" مش هيشوفها تاني. بيانات الطالب نفسها مش هتتغير، وتقدر تبعت دعوة جديدة.`}
          confirmLabel="فصل الحساب"
          tone="danger"
          busy={unlinking}
          onConfirm={async () => {
            const { student, kind } = unlinkTarget;
            setUnlinking(true);
            try {
              await unlinkStudentAccount(student.id, kind);
              storeStudent(kind === 'STUDENT' ? { ...student, studentUid: null } : { ...student, guardianUid: null, guardianUids: [] });
              setUnlinkTarget(null);
              showToast('تم فصل الحساب');
            } catch (err) {
              showToast(userMessage(err, 'تعذر فصل الحساب'));
            } finally {
              setUnlinking(false);
            }
          }}
          onClose={() => setUnlinkTarget(null)}
        />
      ) : null}

      {revokeLinkTarget ? (
        <ConfirmDialog
          title="إيقاف رابط ولي الأمر"
          message={`الرابط اللي اتبعت لولي أمر "${revokeLinkTarget.fullName}" هيبطل يفتح. تقدر تبعت رابط جديد في أي وقت.`}
          confirmLabel="إيقاف الرابط"
          tone="danger"
          busy={revokingLink}
          onConfirm={async () => {
            setRevokingLink(true);
            try {
              const r = await revokeParentMagicLink(revokeLinkTarget.id);
              setRevokeLinkTarget(null);
              showToast(r.revoked ? 'تم إيقاف رابط ولي الأمر' : 'لا يوجد رابط شغال لولي أمر هذا الطالب');
            } catch (err) {
              showToast(userMessage(err, 'تعذر إيقاف الرابط'));
            } finally {
              setRevokingLink(false);
            }
          }}
          onClose={() => setRevokeLinkTarget(null)}
        />
      ) : null}

      {deleteStudentTarget ? (
        <ConfirmDialog
          title="تأكيد حذف الطالب"
          message={`الحذف للسجل اللي اتضاف بالغلط. لو "${deleteStudentTarget.fullName}" ساب المدرس بس، ارجع واستخدم «إيقاف الطالب». لو حذفت السجل هيختفي من عندك، واسترجاعه بيكون من الدعم.`}
          confirmLabel="حذف الطالب"
          tone="danger"
          busy={deletingStudent}
          onConfirm={async () => {
            setDeletingStudent(true);
            try {
              await deleteStudentRecord(deleteStudentTarget);
              removeRosterStudent(qc, workspaceTeacherId, deleteStudentTarget.id);
              setExtraStudents((list) => list.filter((s) => s.id !== deleteStudentTarget.id));
              await Promise.all([
                qc.invalidateQueries({ queryKey: ['ws-count'] }),
                qc.invalidateQueries({ queryKey: ['ws-groups'] }),
                qc.invalidateQueries({ queryKey: ['ws-group'] }),
                qc.invalidateQueries({ queryKey: ['ws-students-p1'] }),
                qc.invalidateQueries({ queryKey: ['ws-students-search'] }),
                qc.invalidateQueries({ queryKey: ['ws-summary'] }),
                qc.invalidateQueries({ queryKey: ['ws-agg'] }),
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
      ? 'dark:border-[var(--accent-border)]/50'
      : accent === 'emerald'
      ? 'dark:border-emerald-500/40'
      : accent === 'cyan'
      ? 'dark:border-cyan-500/40'
      : 'dark:border-amber-500/40';
  return (
    <div
      className={`p-5 rounded-2xl bg-[var(--glass-bg)] backdrop-blur-xl border border-slate-200 ${borderCls} shadow-sm`}
    >
      <div className="text-xs text-slate-500 dark:text-slate-400">{title}</div>
      <div className="text-2xl font-black mt-1 text-slate-900 dark:text-white">{value}</div>
      {sub ? <div className="text-xs text-[var(--accent)] mt-1">{sub}</div> : null}
    </div>
  );
}

function AssistantsSection({
  teacherId,
  teacherName,
  loaded,
  staff,
  invites,
  onChanged,
  onToast,
}: {
  teacherId: string;
  teacherName: string;
  /** False while the list loads and when it failed: then nothing is said about it being empty. */
  loaded: boolean;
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
  const [pExams, setPExams] = useState(false);
  const [pLessons, setPLessons] = useState(false);
  const [pReq, setPReq] = useState(false);
  const [pPay, setPPay] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdInfo, setCreatedInfo] = useState<{
    username: string;
    email: string;
    tempPassword: string;
    phone?: string;
    permissions: string[];
  } | null>(null);
  const [busyStaffUid, setBusyStaffUid] = useState<string | null>(null);
  const [pausing, setPausing] = useState<StaffAccess | null>(null);

  const setStaffActive = async (st: StaffAccess, active: boolean) => {
    setBusyStaffUid(st.assistantUid);
    try {
      await updateStaffPermissions(st.assistantUid, { active });
      onChanged();
      onToast(active ? 'تم تفعيل حساب المساعد' : 'تم إيقاف حساب المساعد');
    } catch (err) {
      onToast(userMessage(err, 'تعذر تحديث حالة حساب المساعد'));
    } finally {
      setBusyStaffUid(null);
      setPausing(null);
    }
  };

  const generateTempPassword = () => {
    setTempPassword(randomTempPassword());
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
    if (tempPassword.length < 10 || !isStrongPassword(tempPassword)) {
      setFormError('كلمة المرور المؤقتة لازم تكون 10 أحرف على الأقل، فيها حرف كبير وحرف صغير ورقم. اضغط «توليد» لكلمة قوية.');
      return;
    }


    setSubmitting(true);
    try {
      const enabledLabels = [
        pQr ? 'مسح QR والحضور' : null,
        pStu ? 'إدارة الطلاب' : null,
        pSub ? 'تحصيل الاشتراكات' : null,
        pMsg ? 'رسائل المجموعات' : null,
        pExams ? 'الامتحانات والجدول والدرجات' : null,
        pLessons ? 'الحصص الأونلاين' : null,
        pReq ? 'طلبات الاشتراك' : null,
        pPay ? 'مراجعة المدفوعات' : null,
      ].filter((x): x is string => Boolean(x));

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
        canManageExams: pExams,
        canManageLessons: pLessons,
        canManageRequests: pReq,
        canReviewPayments: pPay,
      });
      setCreatedInfo({
        username: res.username,
        email: res.email,
        tempPassword,
        phone: phone.trim() || undefined,
        permissions: enabledLabels,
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
    `مرحباً ${info.username}، تم إنشاء حسابك كمساعد للمدرس ${teacherName} على منصة NexoraEdu:\n` +
    `• رابط الدخول: ${teacherOrigin()}\n` +
    `• البريد الإلكتروني: ${info.email}\n` +
    `• كلمة المرور المؤقتة: ${info.tempPassword}\n` +
    (info.permissions.length ? `• الصلاحيات: ${info.permissions.join('، ')}\n` : '') +
    `ملاحظة: عند أول تسجيل دخول سيُطلب منك إجبارياً تعيين كلمة مرور جديدة.`;

  const existingAssistantShareText = (st: StaffAccess) => {
    const perms = [
      st.canScanQr ? 'مسح QR والحضور' : null,
      st.canManageStudents ? 'إدارة الطلاب' : null,
      st.canManageSubscriptions ? 'تحصيل الاشتراكات' : null,
      st.canSendGroupMessages ? 'رسائل المجموعات' : null,
      st.canManageExams ? 'الامتحانات والجدول والدرجات' : null,
      (st.canManageLessons ?? (st.canManageStudents || st.canSendGroupMessages)) ? 'الحصص الأونلاين' : null,
      (st.canManageRequests ?? st.canManageStudents) ? 'طلبات الاشتراك' : null,
      st.canReviewPayments ? 'مراجعة المدفوعات' : null,
    ].filter((x): x is string => Boolean(x));
    return (
      `مرحباً ${st.assistantUsername || st.assistantName}، تذكير ببيانات دخولك كمساعد للمدرس ${teacherName} على منصة NexoraEdu:\n` +
      `• رابط الدخول: ${teacherOrigin()}\n` +
      (st.assistantEmail ? `• البريد الإلكتروني: ${st.assistantEmail}\n` : '') +
      (perms.length ? `• صلاحياتك الحالية: ${perms.join('، ')}\n` : '') +
      `لو نسيت كلمة المرور، تواصل مع المدرس لإعادة تعيينها.`
    );
  };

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
          className="p-5 rounded-2xl glass-card space-y-3"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[var(--accent)]" />
            <h3 className="font-bold text-sm">إضافة مساعد جديد</h3>
          </div>

          {formError ? (
            <div role="alert" className="p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-200 text-xs">
              {formError}
            </div>
          ) : null}

          <div>
            <label htmlFor="assistant-username" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              اسم المساعد
            </label>
            <input
              id="assistant-username"
              type="text"
              autoComplete="off"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setFormError(null);
              }}
              placeholder="مثال: أحمد محمود"
              className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
            />
          </div>

          <div>
            <label htmlFor="assistant-email" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              البريد الإلكتروني للمساعد
            </label>
            <input
              id="assistant-email"
              type="email"
              dir="ltr"
              autoComplete="off"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setFormError(null);
              }}
              placeholder="assistant@example.com"
              className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs text-left outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="assistant-password" className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                كلمة المرور المؤقتة (يُجبر المساعد على تغييرها)
              </label>
              <button
                type="button"
                onClick={generateTempPassword}
                className="text-[11px] font-bold text-[var(--accent)] hover:underline cursor-pointer"
              >
                توليد تلقائي
              </button>
            </div>
            <div className="relative" dir="ltr">
              <input
                id="assistant-password"
                type={showPw ? 'text' : 'password'}
                dir="ltr"
                autoComplete="new-password"
                value={tempPassword}
                onChange={(e) => {
                  setTempPassword(e.target.value);
                  setFormError(null);
                }}
                placeholder={'‏10 أحرف على الأقل'}
                className="w-full pe-12 ps-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs text-left outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="absolute end-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-700 dark:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 cursor-pointer"
                title={showPw ? 'إخفاء' : 'إظهار'}
              >
                {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="assistant-phone" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              رقم واتساب المساعد (لإرسال بيانات الحساب)
            </label>
            <input
              id="assistant-phone"
              type="tel"
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="01XXXXXXXXX"
              className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs text-end outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
            />
          </div>

          <div className="p-3 rounded-xl bg-[var(--glass-bg-soft)] border border-[var(--glass-border)] space-y-2 text-xs">
            <div className="font-bold text-[11px] text-slate-600 dark:text-slate-300">
              صلاحيات المساعد
            </div>
            {[
              ['مسح QR وتسجيل الحضور', pQr, setPQr],
              ['إدارة الطلاب', pStu, setPStu],
              ['تحصيل الاشتراكات', pSub, setPSub],
              ['إرسال رسائل للمجموعات', pMsg, setPMsg],
              ['إدارة الامتحانات والجدول والدرجات', pExams, setPExams],
              ['إدارة الحصص الأونلاين', pLessons, setPLessons],
              ['متابعة طلبات الاشتراك', pReq, setPReq],
              ['مراجعة المدفوعات', pPay, setPPay],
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
            disabled={submitting}
            className="w-full py-2.5 rounded-xl accent-btn text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {submitting ? 'جارٍ إنشاء الحساب...' : 'إنشاء حساب المساعد'}
          </button>
        </form>

        {createdInfo ? (
          <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-[var(--accent-soft)] border border-emerald-200 dark:border-emerald-800/50 space-y-2.5 text-xs">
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
              {createdInfo.phone ? (
                <div dir="ltr" className="text-right">
                  واتساب: <span className="font-mono font-bold">{createdInfo.phone}</span>
                </div>
              ) : null}
            </div>
            <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
              عند أول دخول للمساعد سيُطلب منه إجبارياً تعيين كلمة مرور جديدة.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => openWhatsApp(createdInfo.phone, shareText(createdInfo))}
                className="flex-1 min-w-[140px] px-3 py-2 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white font-bold cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>إرسال عبر واتساب</span>
              </button>
              <button
                type="button"
                onClick={copyCredentials}
                className="px-3 py-2 rounded-xl bg-[var(--glass-bg)] backdrop-blur-xl border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>نسخ البيانات</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <div className="lg:col-span-7 space-y-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="font-bold text-sm">المساعدون وصلاحياتهم</h3>
          {staff.length > 0 ? (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              اضغط على أي صلاحية لتفعيلها أو إيقافها فوراً
            </span>
          ) : null}
        </div>

        {loaded && staff.length === 0 ? (
          <div className="p-8 rounded-2xl glass-card text-center text-xs text-slate-500 dark:text-slate-400">
            لا يوجد مساعدون مسجّلون بعد. أضف أول مساعد من النموذج الجانبي.
          </div>
        ) : null}

        {pausing ? (
          <ConfirmDialog
            title="إيقاف حساب المساعد"
            message={`${pausing.assistantUsername || pausing.assistantName || 'المساعد'} مش هيقدر يدخل على مساحتك لحد ما تفعّله تاني. صلاحياته هتفضل زي ما هي.`}
            confirmLabel="إيقاف الحساب"
            busy={busyStaffUid === pausing.assistantUid}
            onConfirm={() => setStaffActive(pausing, false)}
            onClose={() => setPausing(null)}
          />
        ) : null}

        {staff.map((st) => (
          <div
            key={st.assistantUid}
            className="p-4 rounded-2xl glass-card space-y-3"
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
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{st.assistantPhone}</div>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!st.assistantPhone?.trim()) {
                      onToast('لا يوجد رقم واتساب مسجّل لهذا المساعد — سيتم فتح واتساب لاختيار المحادثة');
                    }
                    openWhatsApp(st.assistantPhone, existingAssistantShareText(st));
                  }}
                  className="min-h-11 px-3 py-1.5 rounded-full text-[11px] font-bold bg-[#22C55E]/15 text-[#15803D] dark:text-[#4ADE80] hover:bg-[#22C55E]/25 inline-flex items-center gap-1 cursor-pointer"
                  title="إرسال بيانات الدخول عبر واتساب"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>واتساب</span>
                </button>
                <button
                  type="button"
                  aria-pressed={st.active}
                  disabled={busyStaffUid === st.assistantUid}
                  onClick={() => (st.active ? setPausing(st) : void setStaffActive(st, true))}
                  className={`min-h-11 px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer disabled:opacity-50 ${
                    st.active
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-[var(--accent-soft)] dark:text-emerald-300'
                      : 'bg-red-100 text-red-700 dark:bg-[#3D161E] dark:text-red-300'
                  }`}
                >
                  {st.active ? 'نشط' : 'موقوف'}
                </button>
              </div>
            </div>
            <div className="pt-2 border-t border-[var(--glass-border)]">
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
                    ['canManageExams', 'الامتحانات والجدول والدرجات'],
                    ['canManageLessons', 'الحصص الأونلاين'],
                    ['canManageRequests', 'طلبات الاشتراك'],
                    ['canReviewPayments', 'مراجعة المدفوعات'],
                  ] as const
                ).map(([field, label]) => {
                  const isOn =
                    field === 'canManageLessons'
                      ? st.canManageLessons ?? (st.canManageStudents || st.canSendGroupMessages)
                      : field === 'canManageRequests'
                      ? st.canManageRequests ?? st.canManageStudents
                      : Boolean(st[field]);
                  return (
                    <button
                      key={field}
                      type="button"
                      aria-pressed={isOn}
                      disabled={busyStaffUid === st.assistantUid}
                      onClick={async () => {
                        setBusyStaffUid(st.assistantUid);
                        try {
                          await updateStaffPermissions(st.assistantUid, { [field]: !isOn });
                          onChanged();
                          onToast('تم تحديث صلاحيات المساعد');
                        } catch (err) {
                          onToast(userMessage(err, 'تعذر تحديث صلاحيات المساعد'));
                        } finally {
                          setBusyStaffUid(null);
                        }
                      }}
                      className={`min-h-11 px-3 py-1.5 rounded-xl font-bold transition cursor-pointer disabled:opacity-50 ${
                        isOn
                          ? 'accent-btn'
                          : 'bg-[var(--glass-bg-soft)] text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ))}

        {invites
          .filter((i) => !i.claimedByUid)
          .map((inv) => (
            <div
              key={inv.id}
              className="p-3.5 rounded-2xl bg-[var(--glass-bg-soft)] border border-dashed border-[var(--glass-border)] flex items-center justify-between text-xs"
            >
              <div>
                <span className="font-bold">{inv.assistantName}</span> •{' '}
                <span className="font-mono text-[var(--accent)] font-bold">{inv.assistantCode}</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  openWhatsApp(
                    inv.assistantPhone,
                    `كود دعوتك كمساعد للمدرس ${teacherName} على NexoraEdu هو: ${inv.assistantCode}`
                  )
                }
                className="px-3 py-1 rounded-lg bg-[#15803D] text-white font-bold cursor-pointer"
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
  roster,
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
  roster: Student[] | null;
  announcements: { id: string; groupName: string; title: string; body: string; senderName: string }[];
  hasMore?: boolean;
  onLoadMore?: () => void;
  onSent: () => void;
}) {
  const [groupName, setGroupName] = useState('الكل');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The number of students is shown only when the whole roster is here: a first page would give a wrong one. */
  const countOf = (g: string) => (roster ? ` (${students.filter((s) => g === 'الكل' || inGroup(s, g)).length})` : '');

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!title.trim() || !body.trim()) {
      setSendError('اكتب عنوان الرسالة ونصها.');
      return;
    }
    setSendError(null);
    setBusy(true);
    try {
      await sendGroupAnnouncement({
        teacherId,
        senderUid,
        senderName,
        senderRole,
        groupName,
        title,
        body,
        roster,
      });
    } catch (err) {
      setSendError(userMessage(err, 'تعذر إرسال الإشعار. لم يصل لأي طالب، حاول مرة أخرى.'));
      return;
    } finally {
      setBusy(false);
    }
    setTitle('');
    setBody('');
    onSent();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <form
        onSubmit={handleSend}
        className="lg:col-span-5 p-5 rounded-2xl glass-card space-y-3"
      >
        <h3 className="font-bold text-sm">إرسال رسالة / إعلان للمجموعة</h3>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          تظهر الرسالة فوراً داخل بوابة الطالب وولي الأمر (لا تُرسل واتساب).
        </p>
        <label className="block space-y-1">
          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">المجموعة المستهدفة</span>
          <select
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs font-bold outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
          >
            <option value="الكل">جميع الطلاب{countOf('الكل')}</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g}{countOf(g)}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">عنوان الرسالة</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="مثال: تعديل موعد حصة الجمعة"
            className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">نص الرسالة</span>
          <textarea
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="اكتب تفاصيل الرسالة للطلاب..."
            className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
          />
        </label>
        {title.trim() && body.trim() ? (
          <div className="p-2.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[11px] text-[var(--accent)] font-semibold">
            معاينة الإرسال: ستصل إلى{' '}
            <strong>{groupName === 'الكل' ? 'جميع الطلاب' : groupName}{countOf(groupName)}</strong>{' '}
            داخل البوابة.
          </div>
        ) : null}
        {sendError ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{sendError}</p> : null}
        <button disabled={busy} className="w-full py-2.5 rounded-xl accent-btn text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60">
          <Send className="w-4 h-4" />
          <span>{busy ? 'جارٍ الإرسال...' : 'إرسال فوري'}</span>
        </button>
      </form>

      <div className="lg:col-span-7 space-y-2.5">
        {announcements.map((a) => (
          <div
            key={a.id}
            className="p-4 rounded-2xl glass-card"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm">{a.title}</span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--accent-soft)] dark:bg-[var(--accent)]/15 text-[var(--accent)] font-bold">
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
            className="w-full py-2.5 rounded-xl glass-card text-xs font-bold text-[var(--accent)] cursor-pointer"
          >
            تحميل المزيد من الرسائل
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** What students read as the homework date, e.g. "الجمعة 25/12/2026". */
const dueDateLabel = (key: string) =>
  `${new Date(`${key}T12:00:00`).toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long' })} ${key.split('-').reverse().join('/')}`;
/** The date inside such a label, for <input type="date">; '' for older free text. */
const dueDateKey = (label?: string | null) => {
  const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(label ?? '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};

function AcademicsSection({
  teacherId,
  teacherName,
  students,
  exams,
  schedules,
  schedulesLoaded,
  materials,
  materialsLoaded,
  canEdit,
  canEditMaterials,
  canDelete,
  hasMoreExams,
  onLoadMoreExams,
  onRefresh,
}: {
  teacherId: string;
  teacherName: string;
  students: Student[];
  exams: { id: string; studentId?: string; studentName: string; examTitle: string; score: number; maxScore: number; examDateLabel: string }[];
  schedules: { id: string; groupName: string; dayOfWeek: string; startTime: string; endTime?: string | null; location?: string | null }[];
  materials: { id: string; title: string; groupName: string; materialType: string; description?: string | null; resourceUrl?: string | null; dueDateLabel?: string | null }[];
  /** False while the list loads and when it failed: then nothing is said about it being empty. */
  schedulesLoaded: boolean;
  materialsLoaded: boolean;
  /** Grades and weekly schedule. */
  canEdit: boolean;
  canEditMaterials: boolean;
  /** Deleting is the teacher's alone (firestore.rules). */
  canDelete: boolean;
  hasMoreExams?: boolean;
  onLoadMoreExams?: () => void;
  onRefresh: (what: 'exams' | 'schedules' | 'materials') => void;
}) {
  const DAY_LABELS: Record<string, string> = {
    SAT: 'السبت',
    SUN: 'الأحد',
    MON: 'الاثنين',
    TUE: 'الثلاثاء',
    WED: 'الأربعاء',
    THU: 'الخميس',
    FRI: 'الجمعة',
  };
  const MATERIAL_LABELS: Record<string, string> = {
    NOTES_PDF: 'مذكرة PDF',
    HOMEWORK: 'واجب',
    SUMMARY: 'ملخص',
    EXAM_MODEL: 'نموذج امتحان',
    VIDEO: 'فيديو',
  };
  const groupNames = useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => namesOf(s).forEach((g) => set.add(g)));
    schedules.forEach((sc) => sc.groupName && set.add(sc.groupName));
    return Array.from(set);
  }, [students, schedules]);

  const recipientUidsForGroup = (grp: string) => {
    const out: string[] = [];
    for (const s of students) {
      if (inGroup(s, grp)) {
        if (s.studentUid) out.push(s.studentUid);
        out.push(...guardianUidsOf(s));
      }
    }
    return Array.from(new Set(out)).slice(0, 500);
  };

  const [studentId, setStudentId] = useState('');
  const [examGroup, setExamGroup] = useState('');
  // the list can arrive after the screen opens: until one is chosen it is the first student, as the field shows
  const examStudent = students.find((s) => s.id === studentId) ?? students[0];
  const examGroups = groupsOf(examStudent ?? {});
  const [examTitle, setExamTitle] = useState('');
  const [score, setScore] = useState('');
  const [maxScore, setMaxScore] = useState('100');
  const [examError, setExamError] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);

  // Class Schedule state
  const [showAddSched, setShowAddSched] = useState(false);
  const [schedGroup, setSchedGroup] = useState(groupNames[0] || '');
  const [schedDay, setSchedDay] = useState<'SAT' | 'SUN' | 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI'>('SAT');
  const [schedStart, setSchedStart] = useState('16:00');
  const [schedEnd, setSchedEnd] = useState('');

  const formatTime12hAr = (hhmm: string): string => {
    const [hStr, mStr] = hhmm.split(':');
    const h = Number(hStr);
    const m = Number(mStr);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
    const period = h >= 12 ? 'م' : 'ص';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
  };
  /** Back to the value of <input type="time">; '' when the saved text is not a time. */
  const parseTime12hAr = (label?: string | null): string => {
    const m = /^(\d{1,2}):(\d{2})\s*(ص|م)?/.exec((label ?? '').trim());
    if (!m) return '';
    const h = m[3] ? (Number(m[1]) % 12) + (m[3] === 'م' ? 12 : 0) : Number(m[1]);
    return `${String(h).padStart(2, '0')}:${m[2]}`;
  };
  const [schedLoc, setSchedLoc] = useState('');
  const [schedBusy, setSchedBusy] = useState(false);
  const [schedError, setSchedError] = useState('');
  const [editSched, setEditSched] = useState<(typeof schedules)[number] | null>(null);
  const [toDelete, setToDelete] = useState<{ kind: 'schedule' | 'material'; id: string; label: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const closeSchedForm = () => {
    setShowAddSched(false);
    setEditSched(null);
    setSchedEnd('');
    setSchedLoc('');
    setSchedError('');
  };
  const openSchedEdit = (sc: (typeof schedules)[number]) => {
    setEditSched(sc);
    setSchedGroup(sc.groupName);
    setSchedDay(sc.dayOfWeek as typeof schedDay);
    setSchedStart(parseTime12hAr(sc.startTime));
    setSchedEnd(parseTime12hAr(sc.endTime));
    setSchedLoc(sc.location || '');
    setSchedError('');
    setShowAddSched(true);
  };

  // Study Material state
  const [showAddMat, setShowAddMat] = useState(false);
  const [matTitle, setMatTitle] = useState('');
  const [matType, setMatType] = useState<'NOTES_PDF' | 'HOMEWORK' | 'SUMMARY' | 'EXAM_MODEL' | 'VIDEO'>('NOTES_PDF');
  const [matGroup, setMatGroup] = useState(groupNames[0] || '');
  const [matUrl, setMatUrl] = useState('');
  const [matFile, setMatFile] = useState<File | null>(null);
  const [matDue, setMatDue] = useState('');
  const [matDesc, setMatDesc] = useState('');
  const [matBusy, setMatBusy] = useState(false);
  const [matError, setMatError] = useState('');
  const [editMat, setEditMat] = useState<(typeof materials)[number] | null>(null);

  const closeMatForm = () => {
    setShowAddMat(false);
    setEditMat(null);
    setMatTitle('');
    setMatUrl('');
    setMatFile(null);
    setMatDue('');
    setMatDesc('');
    setMatError('');
  };
  const openMatEdit = (m: (typeof materials)[number]) => {
    setEditMat(m);
    setMatTitle(m.title);
    setMatType(m.materialType as typeof matType);
    setMatGroup(m.groupName);
    setMatUrl(m.resourceUrl || '');
    setMatFile(null);
    setMatDue(dueDateKey(m.dueDateLabel));
    setMatDesc(m.description || '');
    setMatError('');
    setShowAddMat(true);
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      if (toDelete.kind === 'schedule') {
        await deleteClassSchedule(toDelete.id);
        if (editSched?.id === toDelete.id) closeSchedForm();
        onRefresh('schedules');
      } else {
        await deleteStudyMaterial(toDelete.id);
        if (editMat?.id === toDelete.id) closeMatForm();
        onRefresh('materials');
      }
    } catch {
      if (toDelete.kind === 'schedule') setSchedError('تعذر حذف الموعد.');
      else setMatError('تعذر حذف العنصر.');
    } finally {
      setDeleting(false);
      setToDelete(null);
    }
  };

  const handleAddSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const grp = schedGroup.trim();
    if (!grp || !schedStart.trim()) {
      setSchedError('أدخل اسم المجموعة ووقت البداية.');
      return;
    }
    if (schedEnd.trim() && schedEnd <= schedStart) {
      setSchedError('وقت النهاية لازم يكون بعد وقت البداية.');
      return;
    }
    setSchedBusy(true);
    setSchedError('');
    try {
      const slot = {
        groupName: grp,
        dayOfWeek: schedDay,
        startTime: formatTime12hAr(schedStart.trim()),
        endTime: schedEnd.trim() ? formatTime12hAr(schedEnd.trim()) : null,
        location: schedLoc.trim() || null,
      };
      if (schedules.some((s) => s.id !== editSched?.id && s.groupName === grp && s.dayOfWeek === slot.dayOfWeek && minutesOf(s.startTime) === minutesOf(slot.startTime))) {
        setSchedError('الموعد ده متسجل للمجموعة دي بالفعل.');
        return;
      }
      if (editSched) {
        await updateClassSchedule(editSched.id, { ...slot, ...(grp === editSched.groupName ? {} : { recipientUids: recipientUidsForGroup(grp) }) });
      } else {
        await createClassSchedule({ teacherId, teacherName, ...slot, recipientUids: recipientUidsForGroup(grp) });
      }
      closeSchedForm();
      onRefresh('schedules');
      // Best-effort sync portal cards for students in that group
      students.filter((s) => inGroup(s, grp)).slice(0, 20).forEach((s) => void publishPortalCard(s).catch(() => undefined));
    } catch (err) {
      setSchedError(userMessage(err, 'تعذر حفظ الموعد.'));
    } finally {
      setSchedBusy(false);
    }
  };

  const handleAddMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = matTitle.trim();
    const grp = matGroup.trim();
    if (!title || !grp) {
      setMatError('أدخل عنوان المذكرة/الواجب والمجموعة.');
      return;
    }
    setMatBusy(true);
    setMatError('');
    try {
      let url = matUrl.trim() || null;
      if (matFile) {
        url = await uploadStudyMaterialFile(teacherId, matFile);
      } else if (url && !/^https:\/\/.+/.test(url)) {
        setMatError('الرابط يجب أن يبدأ بـ https://');
        setMatBusy(false);
        return;
      }
      const item = {
        groupName: grp,
        materialType: matType,
        title,
        description: matDesc.trim() || null,
        resourceUrl: url,
        // an older free-text date is kept until a real one is chosen
        dueDateLabel: matType !== 'HOMEWORK' ? null : matDue ? dueDateLabel(matDue) : dueDateKey(editMat?.dueDateLabel) ? null : editMat?.dueDateLabel ?? null,
      };
      if (editMat) {
        await updateStudyMaterial(editMat.id, { ...item, ...(grp === editMat.groupName ? {} : { recipientUids: recipientUidsForGroup(grp) }) });
      } else {
        await createStudyMaterial({ teacherId, teacherName, ...item, recipientUids: recipientUidsForGroup(grp) });
      }
      closeMatForm();
      onRefresh('materials');
    } catch (err) {
      setMatError(userMessage(err, 'تعذر حفظ المذكرة أو الواجب.'));
    } finally {
      setMatBusy(false);
    }
  };

  const savingExam = useRef(false);
  const [examBusy, setExamBusy] = useState(false);
  const handleAddExam = async (e: React.FormEvent) => {
    e.preventDefault();
    const stu = examStudent;
    const missing = !stu ? 'اختر الطالب.' : !examTitle.trim() ? 'اكتب اسم الامتحان.' : !score ? 'اكتب درجة الطالب.' : '';
    if (!stu || missing) {
      setExamError(missing);
      return;
    }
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
    if (savingExam.current) return; // a second click while the first one is on its way
    savingExam.current = true;
    setExamBusy(true);
    setExamError('');
    try {
      await createExamResult({
        teacherId,
        student: rowFor(stu, examGroups.find((g) => g.name === examGroup) ?? examGroups[0] ?? null),
        examTitle,
        score: value,
        maxScore: max,
        examDateLabel: todayDateKey(),
      });
    } catch (e) {
      setExamError(e instanceof DailyLimitError ? e.message : 'تعذر رصد الدرجة، تأكد من البيانات وحاول مرة أخرى.');
      return;
    } finally {
      savingExam.current = false;
      setExamBusy(false);
    }
    setExamTitle('');
    setScore('');
    onRefresh('exams');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <div className="p-5 rounded-2xl glass-card space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-sm flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-[var(--accent)]" />
            <span>الامتحانات والدرجات ({exams.length})</span>
          </h3>
          {canEdit && groupNames.length > 0 ? (
            <button
              type="button"
              onClick={() => setBulkOpen(true)}
              className="px-3 py-1.5 rounded-xl border border-[var(--accent-border)] text-[var(--accent)] text-xs font-bold cursor-pointer"
            >
              رصد جماعي لمجموعة
            </button>
          ) : null}
        </div>
        {bulkOpen ? (
          <Suspense fallback={null}>
            <BulkGradingModal
              teacherId={teacherId}
              students={students}
              groups={groupNames}
              onClose={() => setBulkOpen(false)}
              onDone={() => onRefresh('exams')}
            />
          </Suspense>
        ) : null}
        {canEdit && students.length > 0 ? (
          <form onSubmit={handleAddExam} className="space-y-2 pb-3 border-b border-[var(--glass-border)]">
            <select
              value={examStudent?.id ?? ''}
              onChange={(e) => setStudentId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName}
                </option>
              ))}
            </select>
            {examGroups.length > 1 ? (
              <select
                aria-label="مجموعة الامتحان"
                value={examGroups.some((g) => g.name === examGroup) ? examGroup : examGroups[0].name}
                onChange={(e) => setExamGroup(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs outline-none focus:border-[var(--accent-border)]"
              >
                {examGroups.map((g) => (
                  <option key={g.id} value={g.name}>{g.name}</option>
                ))}
              </select>
            ) : null}
            <label className="block">
              <span className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">اسم الامتحان</span>
              <input
                type="text"
                value={examTitle}
                onChange={(e) => setExamTitle(e.target.value)}
                placeholder="مثلًا: امتحان الباب الأول"
                className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">درجة الطالب</label>
                <input
                  type="number"
                  value={score}
                  onChange={(e) => setScore(e.target.value)}
                  placeholder="الدرجة"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">الدرجة العظمى</label>
                <input
                  type="number"
                  value={maxScore}
                  onChange={(e) => setMaxScore(e.target.value)}
                  placeholder="100"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
                />
              </div>
            </div>
            {examError ? (
              <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">
                {examError}
              </p>
            ) : null}
            <button disabled={examBusy} className="w-full py-2 rounded-xl accent-btn text-xs font-bold disabled:opacity-60">
              {examBusy ? 'جارٍ الحفظ...' : 'رصد الدرجة'}
            </button>
          </form>
        ) : null}
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {exams.map((ex) => (
            <div key={ex.id} className="p-2.5 rounded-xl bg-[var(--glass-bg-soft)] text-xs flex justify-between">
              <div>
                <div className="font-bold">{ex.studentName}</div>
                <div className="text-slate-500 dark:text-slate-400">{ex.examTitle}</div>
              </div>
              <div className="flex items-center gap-2">
                <div className="font-black text-[var(--accent)]">
                  <bdi dir="ltr">{ex.score} / {ex.maxScore}</bdi>
                </div>
                {(() => {
                  const stu = students.find((s) => s.id === ex.studentId);
                  if (!stu) return null;
                  return (
                    <button
                      onClick={() =>
                        openWhatsApp(
                          stu.guardianPhone || stu.phone,
                          examMessage({ studentName: stu.fullName, score: ex.score, maxScore: ex.maxScore, examTitle: ex.examTitle, code: stu.joinCode })
                        )
                      }
                      className="px-2 py-1 rounded-lg bg-[#15803D] text-white font-bold flex items-center gap-1"
                    >
                      <span>واتساب</span>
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
              className="w-full py-2 rounded-xl border border-[var(--glass-border)] text-xs font-bold text-[var(--accent)] cursor-pointer"
            >
              تحميل المزيد
            </button>
          ) : null}
        </div>
      </div>

      <div className="p-5 rounded-2xl glass-card space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-sm">جدول الحصص ({schedules.length})</h3>
          {canEdit ? (
            <button
              type="button"
              onClick={() => {
                if (showAddSched) return closeSchedForm();
                setShowAddSched(true);
                if (!schedGroup && groupNames[0]) setSchedGroup(groupNames[0]);
              }}
              className="min-h-11 px-3 rounded-xl accent-btn text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showAddSched ? 'إغلاق' : 'إضافة موعد'}</span>
            </button>
          ) : null}
        </div>

        {showAddSched && canEdit ? (
          <form onSubmit={handleAddSchedule} className="p-3 rounded-xl bg-[var(--glass-bg-soft)] border border-[var(--glass-border)] space-y-2 text-xs">
            <input
              list="sched-groups-list"
              value={schedGroup}
              onChange={(e) => setSchedGroup(e.target.value)}
              placeholder="اسم المجموعة"
              aria-label="اسم المجموعة"
              className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--bg-base)] outline-none focus:border-[var(--accent-border)]"
            />
            <datalist id="sched-groups-list">
              {groupNames.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">اليوم</span>
                <select
                  value={schedDay}
                  onChange={(e) => setSchedDay(e.target.value as typeof schedDay)}
                  aria-label="اليوم"
                  className="w-full min-h-11 px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--bg-base)] outline-none focus:border-[var(--accent-border)]"
                >
                  {Object.entries(DAY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">وقت البداية</span>
                <input
                  type="time"
                  dir="ltr"
                  value={schedStart}
                  onChange={(e) => setSchedStart(e.target.value)}
                  aria-label="وقت البداية"
                  className="w-full min-h-11 px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--bg-base)] outline-none focus:border-[var(--accent-border)]"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">وقت النهاية (اختياري)</span>
                <input
                  type="time"
                  dir="ltr"
                  value={schedEnd}
                  onChange={(e) => setSchedEnd(e.target.value)}
                  aria-label="وقت النهاية"
                  className="w-full min-h-11 px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--bg-base)] outline-none focus:border-[var(--accent-border)]"
                />
              </label>
            </div>
            <input
              value={schedLoc}
              onChange={(e) => setSchedLoc(e.target.value)}
              placeholder="المكان / السنتر (اختياري)"
              aria-label="المكان أو السنتر"
              className="w-full min-h-11 px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--bg-base)] outline-none focus:border-[var(--accent-border)]"
            />
            {schedError ? <p role="alert" className="text-[11px] font-bold text-red-600 dark:text-red-300">{schedError}</p> : null}
            <button type="submit" disabled={schedBusy} className="w-full min-h-11 rounded-xl accent-btn font-bold cursor-pointer disabled:opacity-60">
              {schedBusy ? 'جارٍ الحفظ...' : editSched ? 'حفظ تعديل الموعد' : 'حفظ الموعد'}
            </button>
          </form>
        ) : null}

        {schedulesLoaded && schedules.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد حصص مسجلة في الجدول بعد.</p>
        ) : null}
        {schedules.map((sc) => (
          <div key={sc.id} className="p-3 rounded-xl bg-[var(--glass-bg-soft)] text-xs flex items-start justify-between gap-2">
            <div>
              <div className="font-bold">{sc.groupName}</div>
              <div className="text-slate-500 dark:text-slate-400">
                {DAY_LABELS[sc.dayOfWeek] || sc.dayOfWeek} • {sc.startTime}
                {sc.endTime ? ` - ${sc.endTime}` : ''}
                {sc.location ? ` • ${sc.location}` : ''}
              </div>
            </div>
            <div className="flex shrink-0">
              {canEdit ? (
                <button
                  type="button"
                  aria-label={`تعديل موعد ${sc.groupName}`}
                  onClick={() => openSchedEdit(sc)}
                  className="min-w-11 min-h-11 flex items-center justify-center rounded-xl text-[var(--accent)] hover:bg-[var(--accent)]/10 cursor-pointer"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              ) : null}
              {canDelete ? (
                <button
                  type="button"
                  aria-label="حذف الموعد"
                  onClick={() => setToDelete({ kind: 'schedule', id: sc.id, label: `${sc.groupName}، ${DAY_LABELS[sc.dayOfWeek] || sc.dayOfWeek} ${sc.startTime}` })}
                  className="min-w-11 min-h-11 flex items-center justify-center rounded-xl text-red-500 hover:bg-red-500/10 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      <div className="p-5 rounded-2xl glass-card space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-sm flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[var(--accent)]" />
            <span>المذكرات والواجبات ({materials.length})</span>
          </h3>
          {canEditMaterials ? (
            <button
              type="button"
              onClick={() => {
                if (showAddMat) return closeMatForm();
                setShowAddMat(true);
                if (!matGroup && groupNames[0]) setMatGroup(groupNames[0]);
              }}
              className="min-h-11 px-3 rounded-xl accent-btn text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showAddMat ? 'إغلاق' : 'إضافة'}</span>
            </button>
          ) : null}
        </div>

        {showAddMat && canEditMaterials ? (
          <form onSubmit={handleAddMaterial} className="p-3 rounded-xl bg-[var(--glass-bg-soft)] border border-[var(--glass-border)] space-y-2 text-xs">
            <input
              value={matTitle}
              onChange={(e) => setMatTitle(e.target.value)}
              placeholder="عنوان المذكرة أو الواجب"
              aria-label="عنوان المذكرة أو الواجب"
              className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--bg-base)] outline-none focus:border-[var(--accent-border)]"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={matType}
                onChange={(e) => setMatType(e.target.value as typeof matType)}
                aria-label="النوع"
                className="px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--bg-base)] outline-none focus:border-[var(--accent-border)]"
              >
                {Object.entries(MATERIAL_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
              <input
                list="mat-groups-list"
                value={matGroup}
                onChange={(e) => setMatGroup(e.target.value)}
                placeholder="اسم المجموعة"
                aria-label="المجموعة"
                className="px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--bg-base)] outline-none focus:border-[var(--accent-border)]"
              />
              <datalist id="mat-groups-list">
                {groupNames.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </div>
            <input
              value={matUrl}
              onChange={(e) => setMatUrl(e.target.value)}
              dir="ltr"
              placeholder="رابط خارجي https://... (اختياري)"
              aria-label="رابط المذكرة"
              className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--bg-base)] outline-none focus:border-[var(--accent-border)]"
            />
            <label className="block space-y-1">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">أو ارفع ملف PDF أو صورة (يتم ضغط الصور وفحص الملفات تلقائياً)</span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
                onChange={(e) => setMatFile(e.target.files?.[0] || null)}
                className="block w-full text-[11px]"
              />
            </label>
            {matType === 'HOMEWORK' ? (
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  موعد التسليم (اختياري)
                  {editMat?.dueDateLabel && !dueDateKey(editMat.dueDateLabel) ? ` — المكتوب حالياً: ${editMat.dueDateLabel}` : ''}
                </span>
                <input
                  type="date"
                  value={matDue}
                  min={editMat ? undefined : todayDateKey()}
                  onChange={(e) => setMatDue(e.target.value)}
                  aria-label="موعد التسليم"
                  className="w-full min-h-11 px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--bg-base)] outline-none focus:border-[var(--accent-border)]"
                />
              </label>
            ) : null}
            <textarea
              value={matDesc}
              onChange={(e) => setMatDesc(e.target.value)}
              placeholder="وصف أو ملاحظات للطلاب (اختياري)"
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--bg-base)] outline-none focus:border-[var(--accent-border)]"
            />
            {matError ? <p role="alert" className="text-[11px] font-bold text-red-600 dark:text-red-300">{matError}</p> : null}
            <button type="submit" disabled={matBusy} className="w-full min-h-11 rounded-xl accent-btn font-bold cursor-pointer disabled:opacity-60">
              {matBusy ? 'جارٍ الرفع والحفظ...' : editMat ? 'حفظ التعديل' : 'حفظ المذكرة / الواجب'}
            </button>
          </form>
        ) : null}

        {materialsLoaded && materials.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد مذكرات أو واجبات بعد.</p>
        ) : null}
        {materials.map((m) => {
          const safeUrl = safeHttpsUrl(m.resourceUrl);
          return (
            <div key={m.id} className="p-3 rounded-xl bg-[var(--glass-bg-soft)] text-xs flex items-start justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <div className="font-bold truncate">{m.title}</div>
                <div className="text-slate-500 dark:text-slate-400">
                  {m.groupName} • {MATERIAL_LABELS[m.materialType] || m.materialType}
                  {m.dueDateLabel ? ` • تسليم: ${m.dueDateLabel}` : ''}
                </div>
                {m.description ? <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">{m.description}</div> : null}
                {safeUrl ? (
                  <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="inline-block text-[11px] font-bold text-[var(--accent)] hover:underline mt-0.5">
                    فتح الملف / الرابط
                  </a>
                ) : null}
              </div>
              <div className="flex shrink-0">
                {canEditMaterials ? (
                  <button
                    type="button"
                    aria-label={`تعديل ${m.title}`}
                    onClick={() => openMatEdit(m)}
                    className="min-w-11 min-h-11 flex items-center justify-center rounded-xl text-[var(--accent)] hover:bg-[var(--accent)]/10 cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                ) : null}
                {canDelete ? (
                  <button
                    type="button"
                    aria-label="حذف المذكرة أو الواجب"
                    onClick={() => setToDelete({ kind: 'material', id: m.id, label: m.title })}
                    className="min-w-11 min-h-11 flex items-center justify-center rounded-xl text-red-500 hover:bg-red-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {toDelete ? (
        <ConfirmDialog
          title={toDelete.kind === 'schedule' ? 'حذف الموعد؟' : 'حذف المذكرة أو الواجب؟'}
          message={`${toDelete.label}. هيتشال من عندك ومن عند الطلاب، ومش هينفع يرجع.`}
          confirmLabel="حذف"
          busy={deleting}
          onConfirm={confirmDelete}
          onClose={() => setToDelete(null)}
        />
      ) : null}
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
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const totalExpenses = expenses.reduce((acc, e) => acc + e.amount, 0);
  const netProfit = totalCollected - totalExpenses;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!title.trim() || !(Number(amount) > 0)) {
      setError('اكتب بيان المصروف ومبلغ أكبر من صفر.');
      return;
    }
    setError('');
    setBusy(true);
    try {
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
    } catch (err) {
      setError(userMessage(err, 'المصروف ما اتحفظش. حاول مرة أخرى.'));
    } finally {
      setBusy(false);
    }
  };

  const [delExpense, setDelExpense] = useState<{ id: string; title: string } | null>(null);

  return (
    <div className="space-y-5">
      <div className="px-1">
        <h2 className="text-lg font-black text-[var(--text-main)]">المصروفات والأرباح</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          تتبع إيرادات ومصروفات شهر <span className="font-bold text-[var(--accent)]">{formatMonthYearAr(monthKey)}</span> وصافي الربح (سري للمدرس فقط)
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard title="إجمالي الإيرادات" value={formatCurrency(totalCollected)} accent="teal" />
        <KpiCard title="إجمالي المصروفات" value={formatCurrency(totalExpenses)} accent="amber" />
        <KpiCard title="صافي الربح" value={formatCurrency(netProfit)} accent="emerald" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleAdd}
          className="lg:col-span-5 p-5 rounded-2xl glass-card space-y-3"
        >
          <h3 className="font-bold text-sm">إضافة مصروف تشغيلي (سري للمدرس فقط)</h3>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as TeacherExpense['category'])}
            className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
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
            className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
          />
          <input
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="المبلغ (ج.م)"
            className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
          />
          {error ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{error}</p> : null}
          <button disabled={busy} className="w-full py-2.5 rounded-xl accent-btn text-xs font-bold disabled:opacity-60">
            {busy ? 'جارٍ الحفظ...' : 'حفظ المصروف'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-2.5">
          {expenses.map((ex) => (
            <div
              key={ex.id}
              className="p-4 rounded-2xl glass-card flex items-center justify-between text-xs"
            >
              <div>
                <div className="font-bold text-sm">{ex.title}</div>
                <div className="text-slate-500 dark:text-slate-400">
                  {EXPENSE_LABELS[ex.category] ?? ex.category} • {ex.expenseDateLabel}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-black text-red-500">{formatCurrency(ex.amount)}</span>
                <button
                  type="button"
                  onClick={() => setDelExpense(ex)}
                  aria-label={`حذف المصروف ${ex.title}`}
                  className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-red-500 hover:bg-red-50 dark:hover:bg-[#3D161E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 cursor-pointer"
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
              className="w-full py-2.5 rounded-xl glass-card text-xs font-bold text-[var(--accent)] cursor-pointer"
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
          busy={busy}
          onConfirm={async () => {
            setError('');
            setBusy(true);
            try {
              await deleteTeacherExpense(delExpense.id);
              onRefresh();
            } catch (err) {
              setError(userMessage(err, 'المصروف ما اتحذفش. حاول مرة أخرى.'));
            } finally {
              setBusy(false);
              setDelExpense(null);
            }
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
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!subject.trim() || !description.trim()) {
      setError('اكتب عنوان المشكلة وتفاصيلها.');
      return;
    }
    setError('');
    setBusy(true);
    try {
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
    } catch (err) {
      setError(userMessage(err, 'التذكرة ما اتبعتتش. حاول مرة أخرى.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 p-5 rounded-2xl glass-card space-y-3"
      >
        <h3 className="font-bold text-sm">إرسال تذكرة دعم فني</h3>
        <a
          href="https://wa.me/201006836041"
          target="_blank"
          rel="noopener noreferrer"
          className="w-full py-2 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-2 hover:bg-emerald-500/20 transition"
        >
          <MessageCircle className="w-4 h-4" />
          <span>تواصل سريع عبر واتساب الدعم</span>
        </a>
        <input
          type="text"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="عنوان المشكلة"
          className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
        />
        <textarea
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="اشرح التفاصيل..."
          className="w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
        />
        {error ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{error}</p> : null}
        <button disabled={busy} className="w-full py-2.5 rounded-xl accent-btn text-xs font-bold disabled:opacity-60">
          {busy ? 'جارٍ الإرسال...' : 'إرسال التذكرة'}
        </button>
      </form>

      <div className="lg:col-span-7 space-y-2.5">
        {tickets.map((t) => (
          <div
            key={t.id}
            className="p-4 rounded-2xl glass-card space-y-1.5 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm">{t.subject}</span>
              <span className={`px-2 py-0.5 rounded-full font-bold ${
                t.status === 'RESOLVED'
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : t.status === 'IN_PROGRESS'
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                  : 'bg-[var(--glass-bg-soft)] text-slate-700 dark:text-slate-300'
              }`}>
                {t.status === 'RESOLVED' ? 'تم الحل' : t.status === 'IN_PROGRESS' ? 'قيد المراجعة' : t.status === 'OPEN' ? 'مفتوحة' : t.status}
              </span>
            </div>
            <p className="text-slate-500 dark:text-slate-300">{t.description}</p>
            {t.ownerReply ? (
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-[var(--accent-soft)] text-emerald-700 dark:text-emerald-300 font-semibold">
                رد الإدارة: {t.ownerReply}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
