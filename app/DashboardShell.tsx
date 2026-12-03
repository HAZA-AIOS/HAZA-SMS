"use client";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import type { AccessData } from "./AccessControlPanel";
import type { ConfigurationData } from "./ConfigurationPanel";
import type { SecurityData } from "./SecurityPanel";
import type { StudentDirectoryData } from "./StudentDirectoryPanel";
import HomeDashboardPanel from "./HomeDashboardPanel";
import type { AdmissionsData } from "./AdmissionsPanel";
import type { StaffDirectoryData } from "./StaffDirectoryPanel";
import type { TeachersData } from "./TeachersPanel";
import type { StaffAttendanceData } from "./StaffAttendancePanel";
import type { PayrollData } from "./PayrollPanel";
import type { AcademicsData } from "./AcademicsPanel";
import type { CampusChoice } from "../lib/authorization";
import { cn } from "./ui/TailwindPrimitives";
import { navigateDashboardTabs } from "../lib/dashboard-tabs";
import {DashboardAppearanceControl,useDashboardAppearance} from "./DashboardAppearance";
import {dashboardThemeBootstrap,type DashboardTheme} from "../lib/dashboard-theme";
import "./styles/dashboard-mint.css";
import "./styles/dashboard-dialogs.css";
import "./styles/dashboard-kpi.css";
import "./styles/dashboard-home-colours.css";
import "./styles/dashboard-module-tabs.css";
import type { PublicContentData } from "./PublicContentPanel";
import type { StudentPersonalProfile } from "../lib/student-personal-profile";
import { studentText } from "../lib/student-ui-language";

const StudyPanel = lazy(() => import("./StudyPanel"));
const LessonPlanPrintLauncher = lazy(() => import("./LessonPlanPrintLauncher"));
const StaffPersonalProfileForm = lazy(() => import("./StaffPersonalProfileForm"));
const StudentPersonalProfileForm = lazy(() => import("./StudentPersonalProfileForm"));
const DashboardHelpAssistant = lazy(() => import("./DashboardHelpAssistant"));
const AccessControlPanel = lazy(() => import("./AccessControlPanel"));
const ConfigurationPanel = lazy(() => import("./ConfigurationPanel"));
const SecurityPanel = lazy(() => import("./SecurityPanel"));
const StudentDirectoryPanel = lazy(() => import("./StudentDirectoryPanel"));
const AdmissionsPanel = lazy(() => import("./AdmissionsPanel"));
const StaffDirectoryPanel = lazy(() => import("./StaffDirectoryPanel"));
const TeachersPanel = lazy(() => import("./TeachersPanel"));
const StaffAttendancePanel = lazy(() => import("./StaffAttendancePanel"));
const PayrollPanel = lazy(() => import("./PayrollPanel"));
const AcademicsPanel = lazy(() => import("./AcademicsPanel"));
const PromotionPanel = lazy(() => import("./PromotionPanel"));
const ParentWorkspace = lazy(() => import("./ParentWorkspace"));
const StudentRecordPanel = lazy(() => import("./StudentRecordPanel"));
const StudentLearningPanel = lazy(() => import("./StudentLearningPanel"));
const StudentAttendancePanel = lazy(() => import("./StudentAttendancePanel"));
const LiveClassesPanel = lazy(() => import("./LiveClassesPanel"));
const TimetablePanel = lazy(() => import("./TimetablePanel"));
const ExaminationSchedulePanel = lazy(
  () => import("./ExaminationSchedulePanel"),
);
const FeesPanel = lazy(() => import("./FeesPanel"));
const PublicContentPanel = lazy(() => import("./PublicContentPanel"));
const BiometricsPanel = lazy(() => import("./BiometricsPanel"));
const LearningPanel = lazy(() => import("./LearningPanel"));
const HomeworkAssignmentsPanel = lazy(
  () => import("./HomeworkAssignmentsPanel"),
);
const CommunicationsPanel = lazy(() => import("./CommunicationsPanel"));
const PortalPanel = lazy(() => import("./PortalPanel"));
const OperationsPanel = lazy(() => import("./OperationsPanel"));
const AnalyticsPanel = lazy(() => import("./AnalyticsPanel"));
const ProductionReadinessPanel = lazy(
  () => import("./ProductionReadinessPanel"),
);
const TemplatesPanel = lazy(() => import("./TemplatesPanel"));
const ReportsPanel = lazy(() => import("./ReportsPanel"));
const MigrationPanel = lazy(() => import("./MigrationPanel"));

type DashboardNotification = {
  id: string;
  title: string;
  body: string;
  read_at: number | null;
  created_at: number;
};

const navigation = [
  ["🏠", "Home"],
  ["🤝", "Admissions"],
  ["🎓", "Students"],
  ["🪪", "Staff"],
  ["🧑‍🏫", "Teachers"],
  ["📅", "Student Attendance"],
  ["🗓️", "Staff Attendance"],
  ["🫆", "Biometrics"],
  ["💵", "Payroll"],
  ["⚙️", "Configuration"],
  ["🔐", "Access Control"],
  ["🛡️", "Security & Audit"],
  ["📡", "Monitoring"],
  ["🏫", "Academics"],
  ["⬆️", "Promotions"],
  ["🔳", "Timetable"],
  ["🎥", "Live Classes"],
  ["🏅", "Examinations"],
  ["📖", "Learning"],
  ["📚", "Study"],
  ["📘", "Homework"],
  ["📝", "Assignments"],
  ["💰", "Fees"],
  ["🧾", "Accounts"],
  ["🪙", "Expenses"],
  ["💬", "Communication"],
  ["👨‍👩‍👧", "My Portal"],
  ["🧭", "Operations"],
  ["📊", "Analytics"],
  ["📑", "Reports"],
  ["📜", "Templates"],
  ["🌐", "Landing Page"],
  ["📦", "Data Migration"],
] as const;

const navigationCategories = [
  {title: "Main", modules: ["Home", "My Portal"]},
  {title: "Students", modules: ["Admissions", "Students", "Promotions"]},
  {title: "Academics & Learning", modules: ["Academics", "Student Attendance", "Timetable", "Live Classes", "Examinations", "Learning", "Study", "Homework", "Assignments"]},
  {title: "Fees & Finance", modules: ["Fees", "Accounts", "Expenses"]},
  {title: "Staff & Payroll", modules: ["Staff", "Teachers", "Staff Attendance", "Biometrics", "Payroll"]},
  {title: "Communication", modules: ["Communication"]},
  {title: "Reports & Analytics", modules: ["Analytics", "Reports"]},
  {title: "Administration", modules: ["Templates", "Operations", "Configuration", "Access Control", "Security & Audit", "Monitoring", "Landing Page", "Data Migration"]},
];

const dashboardViewSlug = (view: string) =>
  view
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export default function DashboardShell({
  userId,
  initialDashboardTheme = "dark",
  initialStudentProfile = null,
  schoolName,
  activeCampusId,
  campuses,
  organizationWide,
  homeCampus,
  userName,
  userEmail,
  userPhone,
  userAvatarAssetId,
  identityProvider,
  signOutPath,
  canViewPromotions,
  personalParent = false,
  personalStudent = false,
  personalStaff = false,
  canViewStudentAttendance,
  canViewTimetable,
  canViewExaminations,
  canViewLearning,
  canViewAssignments,
  canViewCommunications,
  canViewPortal,
  canViewOperations,
  canViewAnalytics,
  canViewReports,
  canViewTemplates,
  canViewMonitoring,
  canViewFees,
  canViewMigration,
  accessData,
  configurationData,
  securityData,
  studentDirectoryData,
  admissionsData,
  staffDirectoryData,
  teachersData,
  staffAttendanceData,
  payrollData,
  academicsData,
  publicContentData,
}: {
  userId: string;
  initialDashboardTheme?: DashboardTheme;
  initialStudentProfile?: StudentPersonalProfile | null;
  schoolName: string;
  activeCampusId: string | null;
  campuses: CampusChoice[];
  organizationWide: boolean;
  homeCampus: {academicYear:string | null;classes:number;sections:number;subjects:number} | null;
  userName: string;
  userEmail: string;
  userPhone: string | null;
  userAvatarAssetId: string | null;
  identityProvider: "chatgpt" | "managed";
  signOutPath: string;
  canViewPromotions: boolean;
  personalParent?: boolean;
  personalStudent?: boolean;
  personalStaff?: boolean;
  canViewStudentAttendance: boolean;
  canViewTimetable: boolean;
  canViewExaminations: boolean;
  canViewLearning: boolean;
  canViewAssignments: boolean;
  canViewCommunications: boolean;
  canViewPortal: boolean;
  canViewOperations: boolean;
  canViewAnalytics: boolean;
  canViewReports: boolean;
  canViewTemplates: boolean;
  canViewMonitoring: boolean;
  canViewFees: boolean;
  canViewMigration: boolean;
  accessData: AccessData | null;
  configurationData: ConfigurationData | null;
  securityData: SecurityData | null;
  studentDirectoryData: StudentDirectoryData | null;
  admissionsData: AdmissionsData | null;
  staffDirectoryData: StaffDirectoryData | null;
  teachersData: TeachersData | null;
  staffAttendanceData: StaffAttendanceData | null;
  payrollData: PayrollData | null;
  academicsData: AcademicsData | null;
  publicContentData: PublicContentData | null;
}) {
  useEffect(() => {
    if(sessionStorage.getItem('haza-device-return')==='1') {sessionStorage.removeItem('haza-device-return');window.location.assign('/attendance-device');}
  }, []);
  const appearance=useDashboardAppearance(userId,initialDashboardTheme);
  const [studentProfile,setStudentProfile]=useState(initialStudentProfile);
  const studentLanguage=personalStudent ? studentProfile?.appLanguage??"en" : "en";
  const t=(value:string)=>studentText(studentLanguage,value);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [campusOpen, setCampusOpen] = useState(false);
  const [activeView, setActiveView] = useState("Home");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountModal, setAccountModal] = useState<"profile" | "photo" | null>(
    null,
  );
  const accountDialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!accountModal) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = accountDialogRef.current;
    if (!dialog) return;
    const controls = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'button, input:not([type="hidden"]), select, textarea, a[href], [tabindex]',
    )).filter((element) => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0);
    controls()[0]?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setAccountModal(null);
      } else if (event.key === "Tab") {
        const items = controls();
        const first = items[0];
        const last = items[items.length - 1];
        if (!first) { event.preventDefault(); return; }
        if (!dialog.contains(document.activeElement) ||
          (event.shiftKey && document.activeElement === first) ||
          (!event.shiftKey && document.activeElement === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      const target = document.querySelector<HTMLElement>('[aria-label="Open account settings"]') ?? (previous?.isConnected ? previous : null);
      target?.focus();
    };
  }, [accountModal]);
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountMessage, setAccountMessage] = useState("");
  const [accountProfile, setAccountProfile] = useState({
    displayName: initialStudentProfile?.displayName ?? userName,
    phone: userPhone ?? "",
    avatarAssetId: userAvatarAssetId,
  });
  const [avatarVersion, setAvatarVersion] = useState(0);
  const [notifications, setNotifications] = useState<DashboardNotification[]>(
    [],
  );
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  useEffect(() => {
    if (!canViewMonitoring) return;
    const originalFetch = window.fetch.bind(window);
    const instrumentedFetch: typeof window.fetch = async (input, init) => {
      let url: URL | null = null;
      try {
        url = new URL(
          typeof input === "string"
            ? input
            : input instanceof Request
              ? input.url
              : String(input),
          window.location.origin,
        );
      } catch {
        return originalFetch(input, init);
      }
      const shouldRecord =
        url.origin === window.location.origin &&
        url.pathname.startsWith("/api/") &&
        url.pathname !== "/api/monitoring/performance";
      if (!shouldRecord) return originalFetch(input, init);
      const started = performance.now(),
        method = (
          init?.method || (input instanceof Request ? input.method : "GET")
        ).toUpperCase();
      try {
        const response = await originalFetch(input, init),
          durationMs = Math.round(performance.now() - started);
        void originalFetch("/api/monitoring/performance", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            route: url.pathname,
            method,
            statusCode: response.status,
            durationMs,
          }),
          keepalive: true,
        }).catch(() => undefined);
        return response;
      } catch (error) {
        const durationMs = Math.round(performance.now() - started);
        void originalFetch("/api/monitoring/performance", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            route: url.pathname,
            method,
            statusCode: 0,
            durationMs,
          }),
          keepalive: true,
        }).catch(() => undefined);
        throw error;
      }
    };
    window.fetch = instrumentedFetch;
    return () => {
      if (window.fetch === instrumentedFetch) window.fetch = originalFetch;
    };
  }, [canViewMonitoring]);
  const refreshNotifications = useCallback(async () => {
    const response = await fetch("/api/notifications", { cache: "no-store" });
    if (!response.ok) return;
    const result = (await response.json()) as {
      notifications: DashboardNotification[];
      unread: number;
    };
    setNotifications(result.notifications);
    setUnreadNotifications(result.unread);
  }, []);
  useEffect(() => {
    if (!canViewMonitoring) return;
    const heartbeat = () => {
      if (document.visibilityState === "visible")
        void fetch("/api/monitoring/automation", { method: "POST" })
          .then(() => refreshNotifications())
          .catch(() => undefined);
    };
    heartbeat();
    const timer = setInterval(heartbeat, 60000);
    return () => clearInterval(timer);
  }, [canViewMonitoring, refreshNotifications]);
  async function openNotifications() {
    const opening = !notificationsOpen;
    setNotificationsOpen(opening);
    if (!opening) return;
    await refreshNotifications();
  }
  async function markNotificationsRead() {
    const response = await fetch("/api/notifications", { method: "PATCH" });
    if (response.ok) {
      setUnreadNotifications(0);
      setNotifications((items) =>
        items.map((item) => ({ ...item, read_at: item.read_at ?? Date.now() })),
      );
    }
  }
  async function saveAccountProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAccountBusy(true);
    setAccountMessage("");
    const payload = Object.fromEntries(
      new FormData(event.currentTarget).entries(),
    );
    const response = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      body = (await response.json()) as {
        error?: string;
        displayName?: string;
        phone?: string | null;
      };
    setAccountBusy(false);
    setAccountMessage(body.error ?? "Profile settings saved.");
    if (response.ok)
      setAccountProfile((current) => ({
        ...current,
        displayName: body.displayName ?? current.displayName,
        phone: body.phone ?? "",
      }));
  }
  async function uploadAccountPhoto(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setAccountBusy(true);
    setAccountMessage("");
    const response = await fetch("/api/account/profile", {
        method: "POST",
        body: new FormData(form),
      }),
      body = (await response.json()) as {
        error?: string;
        avatarAssetId?: string;
      };
    setAccountBusy(false);
    setAccountMessage(body.error ?? "Profile picture updated.");
    if (response.ok) {
      setAccountProfile((current) => ({
        ...current,
        avatarAssetId: body.avatarAssetId ?? current.avatarAssetId,
      }));
      setAvatarVersion((value) => value + 1);
      form.reset();
    }
  }
  const initials = accountProfile.displayName
    .split(/\s+/)
    .map((v) => v[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const campusName = activeCampusId
    ? (campuses.find((c) => c.id === activeCampusId)?.name ?? "Campus")
    : "All campuses";
  const availableViews = new Set(
    [
      "Home",
      "Live Classes",
      admissionsData && "Admissions",
      studentDirectoryData && "Students",
      staffDirectoryData && "Staff",
      teachersData && "Teachers",
      canViewStudentAttendance && "Student Attendance",
      staffAttendanceData && "Staff Attendance",
      staffAttendanceData?.canManage && "Biometrics",
      payrollData && "Payroll",
      configurationData && "Configuration",
      accessData && "Access Control",
      securityData && "Security & Audit",
      canViewMonitoring && "Monitoring",
      academicsData && "Academics",
      canViewPromotions && "Promotions",
      canViewTimetable && "Timetable",
      canViewExaminations && "Examinations",
      canViewLearning && "Learning",
      (canViewLearning || canViewAssignments) && "Study",
      canViewAssignments && "Homework",
      canViewAssignments && "Assignments",
      canViewFees && "Fees",
      canViewFees && "Accounts",
      canViewFees && "Expenses",
      canViewCommunications && "Communication",
      canViewPortal && "My Portal",
      canViewOperations && "Operations",
      canViewAnalytics && "Analytics",
      canViewReports && "Reports",
      canViewTemplates && "Templates",
      publicContentData && "Landing Page",
      canViewMigration && "Data Migration",
    ].filter((view): view is string => Boolean(view)),
  );
  const visibleNavigation = navigation.filter(([, label]) =>
    availableViews.has(label),
  );
  const availableViewKey = [...availableViews].sort().join("|");
  const navigateTo = useCallback(
    (view: string, historyMode: "push" | "replace" = "push") => {
      const destination = availableViews.has(view) ? view : "Home";
      setActiveView(destination);
      const url = new URL(window.location.href);
      url.searchParams.set("portal", "dashboard");
      if (destination === "Home") url.searchParams.delete("module");
      else url.searchParams.set("module", dashboardViewSlug(destination));
      window.history[historyMode === "replace" ? "replaceState" : "pushState"](
        { dashboardView: destination },
        "",
        url,
      );
    },
    // availableViewKey intentionally tracks permission-driven navigation changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [availableViewKey],
  );
  useEffect(() => {
    const restoreView = () => {
      const moduleSlug = new URL(window.location.href).searchParams.get(
        "module",
      );
      const restored = moduleSlug
        ? [...availableViews].find(
            (view) => dashboardViewSlug(view) === moduleSlug,
          )
        : "Home";
      const destination = restored ?? "Home";
      setActiveView(destination);
      if (moduleSlug && !restored) navigateTo("Home", "replace");
    };
    restoreView();
    window.addEventListener("popstate", restoreView);
    return () => window.removeEventListener("popstate", restoreView);
  }, [availableViewKey, navigateTo]);
  async function chooseCampus(campusId: string) {
    setCampusOpen(false);
    const response = await fetch("/api/session/context", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ campusId }),
    });
    if (response.ok) window.location.reload();
  }
  return (
    <main
      data-dashboard-theme={appearance.resolved}
      suppressHydrationWarning
      className={cn("tms-dashboard min-h-screen bg-[#07091a] text-slate-100",personalParent&&"parent-account")}
      style={
        {
          "--dashboard-sidebar-width": collapsed ? "72px" : "232px",
        } as CSSProperties
      }
    >
      <script dangerouslySetInnerHTML={{__html:dashboardThemeBootstrap(initialDashboardTheme)}}/>
      <header className="dashboard-header fixed inset-x-0 top-0 z-40 flex h-16 items-center gap-3 border-b border-violet-400/15 bg-[#171234]/95 px-4 shadow-[0_12px_35px_rgba(3,4,15,.3)] backdrop-blur-xl transition-[left] duration-200 lg:px-6">
        <button
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/5 text-lg text-white/80 transition hover:border-violet-400/40 hover:bg-violet-500/15 hover:text-white"
          type="button"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={() => {
            if (window.innerWidth < 1024) setMobileOpen(true);
            else setCollapsed((v) => !v);
          }}
        >
          ☰
        </button>
        {activeView !== "Home" && (
          <button
            className="hidden items-center gap-2 rounded-lg px-3 py-2 text-sm text-white/65 transition hover:bg-white/5 hover:text-white sm:flex"
            type="button"
            onClick={() => navigateTo("Home")}
            aria-label="Back to dashboard"
          >
            <span aria-hidden="true">←</span>
            <b>{t("Dashboard")}</b>
          </button>
        )}
        <div className="min-w-0 flex-1">
          <strong className="block truncate text-base font-semibold text-white sm:text-lg">
            {t(personalParent && activeView === "Student Attendance" ? "Child Attendance" : (activeView === "Staff Attendance" && staffAttendanceData?.selfService || personalStudent && activeView === "Student Attendance") ? "My Attendance" : activeView)}
          </strong>
          <small className="hidden truncate text-xs text-violet-200/55 sm:block">
            {t(personalStudent || personalParent ? "Your family learning and personal school records." : "Manage your school with clarity and confidence.")}
          </small>
        </div>
        <div className="relative hidden md:block">
          {personalStudent || personalParent ? <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white/80">🏫 {personalParent?"Linked-family access":campusName}</div> : <>
          <button
            className="flex min-w-44 items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm font-medium text-white/80 transition hover:border-violet-400/40 hover:bg-violet-500/10"
            type="button"
            aria-expanded={campusOpen}
            onClick={() => setCampusOpen((v) => !v)}
          >
            <span className="truncate">🏫 {campusName}</span>
            <span
              className={cn("transition-transform", campusOpen && "rotate-180")}
            >
              ⌄
            </span>
          </button>
          {campusOpen && (
            <div
              className="absolute right-0 top-[calc(100%+8px)] z-50 grid min-w-56 gap-1 rounded-xl border border-white/10 bg-[#11142d] p-2 text-white shadow-2xl"
              role="menu"
            >
              {organizationWide && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => chooseCampus("all")}
                  className="rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-violet-500/15"
                >
                  🏢 All campuses
                </button>
              )}
              {campuses.map((campus) => (
                <button
                  type="button"
                  role="menuitem"
                  key={campus.id}
                  onClick={() => chooseCampus(campus.id)}
                  className="rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-violet-500/15"
                >
                  🏫 {campus.name}
                  {campus.id === activeCampusId ? " ✓" : ""}
                </button>
              ))}
            </div>
          )}
          </>}
        </div>
        <div className="flex items-center gap-2">
          {(studentDirectoryData||staffDirectoryData)&&<label className="hidden h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 xl:flex">
            <span aria-hidden="true">🔎</span>
            <input
              aria-label="Find students or employees"
              placeholder="Find students or employees"
              className="w-56 bg-transparent text-sm text-white outline-none placeholder:text-white/35"
            />
          </label>}
          <Suspense fallback={null}><LessonPlanPrintLauncher compact/></Suspense>
          <div className="relative">
            <button
              className="relative grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-white/5 transition hover:bg-violet-500/15"
              type="button"
              aria-label="Notifications"
              aria-expanded={notificationsOpen}
              onClick={openNotifications}
            >
              🔔
              {unreadNotifications > 0 ? (
                <i className="absolute right-1 top-1 grid min-h-4 min-w-4 place-items-center rounded-full bg-fuchsia-500 px-1 text-[9px] font-bold not-italic text-white ring-2 ring-[#080a1c]">
                  {Math.min(unreadNotifications, 99)}
                </i>
              ) : null}
            </button>
            {notificationsOpen ? (
              <section className="absolute right-0 top-12 z-50 w-[min(360px,calc(100vw-28px))] overflow-hidden rounded-2xl border border-white/10 bg-[#0d1024] shadow-2xl">
                <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                  <div>
                    <b className="block text-sm">Notifications</b>
                    <small className="text-[11px] text-white/45">
                      {unreadNotifications} unread
                    </small>
                  </div>
                  {unreadNotifications > 0 ? (
                    <button
                      type="button"
                      className="text-[11px] font-semibold text-violet-300"
                      onClick={markNotificationsRead}
                    >
                      Mark all read
                    </button>
                  ) : null}
                </header>
                <div className="max-h-96 overflow-y-auto">
                  {notifications.length ? (
                    notifications.map((item) => (
                      <article
                        key={item.id}
                        className={`border-b border-white/7 px-4 py-3 ${item.read_at ? "opacity-60" : "bg-violet-500/7"}`}
                      >
                        <b className="block text-xs text-white">{item.title}</b>
                        <p className="mt-1 text-[11px] leading-relaxed text-white/55">
                          {item.body}
                        </p>
                        <small className="mt-1.5 block text-[10px] text-violet-300/60">
                          {new Date(item.created_at).toLocaleString()}
                        </small>
                      </article>
                    ))
                  ) : (
                    <p className="px-4 py-8 text-center text-xs text-white/45">
                      No notifications yet.
                    </p>
                  )}
                </div>
              </section>
            ) : null}
          </div>
          <div className="relative">
            <button
              className="grid h-10 w-10 overflow-hidden place-items-center rounded-full border-2 border-violet-400/45 bg-violet-700 text-sm font-bold text-white shadow-[0_8px_24px_rgba(109,40,217,.32)] transition hover:border-fuchsia-300"
              type="button"
              aria-label="Open account settings"
              aria-expanded={accountOpen}
              onClick={() => {
                setAccountOpen((value) => !value);
                setNotificationsOpen(false);
              }}
            >
              {accountProfile.avatarAssetId ? (
                <img
                  className="h-full w-full object-cover"
                  src={`/api/account/avatar?v=${avatarVersion}`}
                  alt=""
                />
              ) : (
                initials
              )}
            </button>
            {accountOpen ? (
              <section className="absolute right-0 top-12 z-50 w-72 overflow-hidden rounded-2xl border border-white/10 bg-[#0d1024] text-white shadow-2xl">
                <div className="flex items-center gap-3 border-b border-white/10 p-4">
                  <span className="grid h-11 w-11 shrink-0 overflow-hidden place-items-center rounded-full bg-violet-700 font-bold">
                    {accountProfile.avatarAssetId ? (
                      <img
                        className="h-full w-full object-cover"
                        src={`/api/account/avatar?v=${avatarVersion}`}
                        alt=""
                      />
                    ) : (
                      initials
                    )}
                  </span>
                  <span className="min-w-0">
                    <b className="block truncate text-sm">
                      {accountProfile.displayName}
                    </b>
                    <small className="block truncate text-[11px] text-white/45">
                      {userEmail}
                    </small>
                  </span>
                </div>
                <div className="grid gap-1 p-2">
                  <button
                    type="button"
                    className="rounded-xl px-3 py-2.5 text-left text-sm hover:bg-violet-500/15"
                    onClick={() => {
                      setAccountModal("profile");
                      setAccountOpen(false);
                      setAccountMessage("");
                    }}
                  >
                    👤 {t("Profile settings")}
                  </button>
                  {!personalStudent && (
                  <button
                    type="button"
                    className="rounded-xl px-3 py-2.5 text-left text-sm hover:bg-violet-500/15"
                    onClick={() => {
                      setAccountModal("photo");
                      setAccountOpen(false);
                      setAccountMessage("");
                    }}
                  >
                    📷 Change picture
                  </button>
                  )}
                  {!personalStudent && <DashboardAppearanceControl appearance={appearance}/>}
                  {identityProvider === "managed" ? (
                    <a
                      className="rounded-xl px-3 py-2.5 text-sm hover:bg-violet-500/15"
                      href="/account/password"
                    >
                      🔐 {t("Password & security")}
                    </a>
                  ) : (
                    <p className="rounded-xl px-3 py-2 text-[11px] leading-relaxed text-white/40">
                      🔐 Sign-in security is managed by your ChatGPT account.
                    </p>
                  )}
                  <a
                    className="rounded-xl border-t border-white/10 px-3 py-2.5 text-sm text-rose-300 hover:bg-rose-500/10"
                    href={signOutPath}
                  >
                    ↪ Sign out
                  </a>
                </div>
              </section>
            ) : null}
          </div>
        </div>
      </header>
      {accountModal ? (
        <div
          className="fixed inset-0 z-[80] grid place-items-center bg-black/70 p-4 backdrop-blur-sm"
          ref={accountDialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={
            accountModal === "profile"
              ? t("Profile settings")
              : "Change profile picture"
          }
        >
          <section className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-violet-300/15 bg-[#11142d] p-5 text-white shadow-2xl sm:p-6">
            <header className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-xl font-semibold">
                  {accountModal === "profile"
                    ? t("Profile settings")
                    : "Change profile picture"}
                </h2>
                <p className="mt-1 text-sm text-white/50">
                  {accountModal === "profile"
                    ? personalStudent ? t("Update your personal details and preferences. Official school records and sign-in details stay unchanged.") : "Update the personal details shown in your account."
                    : "Use a clear square image. PNG, JPEG and WebP are supported."}
                </p>
              </div>
              <button
                type="button"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-violet-700 text-white hover:bg-violet-600"
                onClick={() => setAccountModal(null)}
                aria-label="Close"
              >
                ×
              </button>
            </header>
            {accountMessage ? (
              <p className="mb-4 rounded-xl border border-violet-400/20 bg-violet-500/10 px-3 py-2 text-sm text-violet-100">
                {accountMessage}
              </p>
            ) : null}
            {accountModal === "profile" && personalStudent ? (
              <Suspense fallback={<p role="status">Loading profile settings…</p>}><StudentPersonalProfileForm profile={studentProfile} theme={appearance.theme}
                onSaved={({theme,...profile})=>{setStudentProfile(profile);appearance.applySaved(theme);setAccountProfile(current=>({...current,displayName:profile.displayName}));}}
                onCancel={()=>setAccountModal(null)}/></Suspense>
            ) : accountModal === "profile" && personalStaff ? (
              <Suspense fallback={<p role="status">Loading profile settings…</p>}><StaffPersonalProfileForm onCancel={()=>setAccountModal(null)}
                onPhoto={()=>{setAccountMessage("");setAccountModal("photo");}}/></Suspense>
            ) : accountModal === "profile" ? (
              <form className="grid gap-4" onSubmit={saveAccountProfile}>
                <label className="grid gap-1.5 text-sm font-medium">
                  Display name
                  <input
                    className="rounded-xl border border-white/10 bg-[#090c20] px-3 py-3 text-white outline-none focus:border-violet-400"
                    name="displayName"
                    defaultValue={accountProfile.displayName}
                    required
                    minLength={2}
                  />
                </label>
                <label className="grid gap-1.5 text-sm font-medium">
                  Email account
                  <input
                    className="rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-white/55"
                    value={userEmail}
                    readOnly
                  />
                </label>
                <label className="grid gap-1.5 text-sm font-medium">
                  Phone
                  <input
                    className="rounded-xl border border-white/10 bg-[#090c20] px-3 py-3 text-white outline-none focus:border-violet-400"
                    name="phone"
                    defaultValue={accountProfile.phone}
                  />
                </label>
                <div className="mt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    className="rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm"
                    onClick={() => setAccountModal(null)}
                  >
                    Cancel
                  </button>
                  <button
                    className="rounded-xl bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-600"
                    disabled={accountBusy}
                  >
                    {accountBusy ? "Saving…" : "Save settings"}
                  </button>
                </div>
              </form>
            ) : (
              <form className="grid gap-5" onSubmit={uploadAccountPhoto}>
                <div className="mx-auto grid h-28 w-28 overflow-hidden place-items-center rounded-full border-4 border-violet-400/30 bg-violet-700 text-3xl font-bold">
                  {accountProfile.avatarAssetId ? (
                    <img
                      className="h-full w-full object-cover"
                      src={`/api/account/avatar?v=${avatarVersion}`}
                      alt="Current profile"
                    />
                  ) : (
                    initials
                  )}
                </div>
                <label className="grid gap-2 text-sm font-medium">
                  Select picture
                  <input
                    className="rounded-xl border border-dashed border-violet-400/30 bg-[#090c20] p-4 text-sm text-white/70 file:mr-3 file:rounded-lg file:border-0 file:bg-violet-700 file:px-3 file:py-2 file:text-white"
                    name="file"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    required
                  />
                </label>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    className="rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm"
                    onClick={() => setAccountModal(null)}
                  >
                    Cancel
                  </button>
                  <button
                    className="rounded-xl bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-600"
                    disabled={accountBusy}
                  >
                    {accountBusy ? "Uploading…" : "Update picture"}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      ) : null}
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        className={cn(
          "dashboard-sidebar fixed inset-y-0 left-0 z-50 flex w-[232px] -translate-x-full flex-col overflow-hidden border-r border-white/10 bg-[#090b20] text-white shadow-2xl transition-[width,transform] duration-200 lg:translate-x-0",
          mobileOpen && "translate-x-0",
        )}
      >
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-white/10 px-3.5">
          <img
            src="/tms-original-logo-transparent.png"
            alt="The Mentor School logo"
            className="h-8 w-8 shrink-0 object-contain"
          />
          <span
            className={cn(
              "min-w-0 flex-1 transition-opacity",
              collapsed && "hidden",
            )}
          >
            <strong className="block truncate text-sm font-semibold">
              {schoolName}
            </strong>
            <small className="block truncate text-[11px] uppercase tracking-[.16em] text-violet-200/45">
              {t("School Management")}
            </small>
          </span>
          <button
            className={cn(
              "grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/10 text-white/45 hover:bg-white/10 hover:text-white",
              collapsed && "hidden",
            )}
            onClick={() => {
              if (window.innerWidth < 1024) setMobileOpen(false);
              else setCollapsed((v) => !v);
            }}
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
          >
            {collapsed ? "›" : "‹"}
          </button>
        </div>
        <nav
          className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-3"
          aria-label="Main navigation"
        >
          {navigationCategories.map(category => {
            const items = category.modules.flatMap(module => visibleNavigation.filter(([, label]) => label === module));
            if (!items.length) return null;
            return <div key={category.title} role="group" aria-label={category.title}>
              {!collapsed && <div className="sidebar-category-heading">{t(category.title)}</div>}
              {items.map(([icon, label]) => (
            <button
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-white/55 transition hover:bg-white/6 hover:text-white",
                activeView === label &&
                  "bg-gradient-to-r from-violet-600/90 to-fuchsia-600/80 text-white shadow-lg shadow-violet-950/40",
                collapsed &&
                  "lg:mx-auto lg:h-11 lg:w-11 lg:justify-center lg:p-0",
              )}
              type="button"
              aria-current={activeView === label ? "page" : undefined}
              key={label}
              title={t(personalParent && label === "Student Attendance" ? "Child Attendance" : personalStudent && label === "Student Attendance" ? "My Attendance" : label==="Staff Attendance"&&staffAttendanceData?.selfService?"My Attendance":label)}
              onClick={() => {
                navigateTo(label);
                setMobileOpen(false);
              }}
            >
              <span
                className="grid h-7 w-7 shrink-0 place-items-center text-xl leading-none"
                aria-hidden="true"
              >
                {icon}
              </span>
              <span
                className={cn(
                  "truncate transition-opacity",
                  collapsed && "hidden",
                )}
              >
                {t(personalParent && label === "Student Attendance" ? "Child Attendance" : personalStudent && label === "Student Attendance" ? "My Attendance" : label==="Staff Attendance"&&staffAttendanceData?.selfService?"My Attendance":label)}
              </span>
            </button>
              ))}
            </div>;
          })}
        </nav>
      </aside>
      <section
        className="dashboard-workspace min-h-screen px-4 pb-8 pt-20 transition-[margin] duration-200 sm:px-5 lg:px-6"
        aria-label="Workspace"
        onKeyDown={navigateDashboardTabs}
      >
        <Suspense
          fallback={
            <div className="grid min-h-64 place-items-center rounded-2xl border border-white/[.08] bg-[#090d1d]/95 text-sm text-violet-100/60">
              {t("Loading workspace…")}
            </div>
          }
        >
          {activeView === "Home" && personalParent ? <ParentWorkspace mode="overview"/> : activeView === "Home" && personalStudent ? <StudentRecordPanel language={studentLanguage} mode="overview" onNavigate={setActiveView}/> : activeView === "Home" ? (
            <HomeDashboardPanel
              schoolName={schoolName}
              homeCampus={homeCampus}
              selectedCampusId={activeCampusId}
              userName={userName}
              accessData={accessData}
              configurationData={configurationData}
              securityData={securityData}
              studentData={studentDirectoryData}
              admissionsData={admissionsData}
              staffData={staffDirectoryData}
              teachersData={teachersData}
              payrollData={payrollData}
              academicsData={academicsData}
              staffAttendanceData={staffAttendanceData}
              staffSelfService={Boolean(
                staffAttendanceData && !staffDirectoryData && !accessData,
              )}
              availableViews={[...availableViews]}
              onNavigate={navigateTo}
            />
          ) : activeView === "Admissions" && admissionsData ? (
            <AdmissionsPanel data={admissionsData} />
          ) : activeView === "Students" && studentDirectoryData ? (
            <StudentDirectoryPanel data={studentDirectoryData} />
          ) : activeView === "Staff" && staffDirectoryData ? (
            <StaffDirectoryPanel data={staffDirectoryData} transferCampuses={campuses} />
          ) : activeView === "Teachers" && teachersData ? (
            <TeachersPanel data={teachersData} />
          ) : activeView === "Student Attendance" &&
            canViewStudentAttendance ? (
            personalParent ? <ParentWorkspace mode="attendance"/> : personalStudent ? <StudentRecordPanel language={studentLanguage} mode="attendance"/> : <StudentAttendancePanel />
          ) : activeView === "Staff Attendance" && staffAttendanceData ? (
            <StaffAttendancePanel data={staffAttendanceData} />
          ) : activeView === "Payroll" && payrollData ? (
            <PayrollPanel data={payrollData} />
          ) : activeView === "Academics" && academicsData ? (
            <AcademicsPanel key="academics" data={academicsData} />
          ) : activeView === "Biometrics" ? (
            <BiometricsPanel />
          ) : activeView === "Promotions" && canViewPromotions ? (
            <PromotionPanel />
          ) : activeView === "Live Classes" ? (
            <LiveClassesPanel />
          ) : activeView === "Timetable" && canViewTimetable ? (
            personalParent ? <ParentWorkspace mode="timetable"/> : personalStudent ? <StudentRecordPanel language={studentLanguage} mode="timetable"/> : <TimetablePanel />
          ) : activeView === "Examinations" && canViewExaminations ? (
            personalParent ? <ParentWorkspace mode="examinations"/> : personalStudent ? <StudentRecordPanel language={studentLanguage} mode="examinations"/> : <ExaminationSchedulePanel />
          ) : activeView === "Learning" && canViewLearning ? (
            personalParent ? <ParentWorkspace mode="learning"/> : personalStudent ? <StudentLearningPanel /> : <LearningPanel />
          ) : activeView === "Study" && (canViewLearning || canViewAssignments) ? (
            <StudyPanel key={activeCampusId || "all"}/>
          ) : activeView === "Homework" && canViewAssignments ? (
            <HomeworkAssignmentsPanel key="homework" kind="homework" />
          ) : activeView === "Assignments" && canViewAssignments ? (
            <HomeworkAssignmentsPanel key="assignment" kind="assignment" />
          ) : activeView === "Communication" && canViewCommunications ? (
            <CommunicationsPanel />
          ) : activeView === "My Portal" && canViewPortal ? (
            personalParent ? <ParentWorkspace mode="portal"/> : <PortalPanel />
          ) : activeView === "Operations" && canViewOperations ? (
            <OperationsPanel />
          ) : activeView === "Analytics" && canViewAnalytics ? (
            <AnalyticsPanel />
          ) : activeView === "Templates" && canViewTemplates ? (
            <TemplatesPanel key={activeCampusId || "all"}/>
          ) : activeView === "Reports" && canViewReports ? (
            <ReportsPanel />
          ) : activeView === "Fees" && canViewFees ? (
            <FeesPanel key="fees" />
          ) : (activeView === "Accounts" || activeView === "Expenses") &&
            canViewFees ? (
            <FeesPanel
              key={activeView}
              initialTab={activeView === "Accounts" ? "accounts" : "expenses"}
            />
          ) : activeView === "Landing Page" && publicContentData ? (
            <PublicContentPanel
              data={publicContentData}
              initialTab="downloads"
            />
          ) : activeView === "Configuration" && configurationData ? (
            <ConfigurationPanel data={configurationData} />
          ) : activeView === "Access Control" && accessData ? (
            <AccessControlPanel data={accessData} />
          ) : activeView === "Security & Audit" && securityData ? (
            <SecurityPanel data={securityData} schoolName={schoolName} />
          ) : activeView === "Monitoring" && canViewMonitoring ? (
            <ProductionReadinessPanel />
          ) : activeView === "Data Migration" && canViewMigration ? (
            <MigrationPanel />
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-5">
                <div>
                  <span className="text-xs font-black uppercase tracking-[.18em] text-red-600">
                    PROTECTED WORKSPACE
                  </span>
                  <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
                    {schoolName}
                  </h1>
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
                    Signed in securely as {userName}. This section is not
                    available for your role.
                  </p>
                </div>
                <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-700 ring-1 ring-emerald-200">
                  Authenticated
                </span>
              </div>
            </div>
          )}
        </Suspense>
      </section>
      <Suspense fallback={null}><DashboardHelpAssistant
        activeView={activeView}
        campusName={campusName}
        availableViews={[...availableViews]}
        onNavigate={navigateTo}
      /></Suspense>
    </main>
  );
}
