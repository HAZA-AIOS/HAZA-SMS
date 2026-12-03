"use client";
import PerformanceCards from "./PerformanceCards";
import FinancialDashboard from "./FinancialDashboard";
import type { AccessData } from "./AccessControlPanel";
import type { ConfigurationData } from "./ConfigurationPanel";
import type { SecurityData } from "./SecurityPanel";
import type { StudentDirectoryData } from "./StudentDirectoryPanel";
import type { StaffAttendanceData } from "./StaffAttendancePanel";
import type { AdmissionsData } from "./AdmissionsPanel";
import type { StaffDirectoryData } from "./StaffDirectoryPanel";
import type { TeachersData } from "./TeachersPanel";
import type { PayrollData } from "./PayrollPanel";
import type { AcademicsData } from "./AcademicsPanel";

const accents = ["#8b5cf6", "#22c55e", "#f97316", "#d946ef"];

export default function HomeDashboardPanel({
  schoolName,
  homeCampus,
  selectedCampusId,
  userName,
  accessData,
  configurationData,
  securityData,
  studentData,
  admissionsData,
  staffData,
  teachersData,
  payrollData,
  academicsData,
  staffAttendanceData,
  staffSelfService,
  availableViews,
  onNavigate,
}: {
  schoolName: string;
  selectedCampusId: string | null;
  homeCampus: {academicYear:string | null;classes:number;sections:number;subjects:number} | null;
  userName: string;
  accessData: AccessData | null;
  configurationData: ConfigurationData | null;
  securityData: SecurityData | null;
  studentData: StudentDirectoryData | null;
  admissionsData: AdmissionsData | null;
  staffData: StaffDirectoryData | null;
  teachersData: TeachersData | null;
  payrollData: PayrollData | null;
  academicsData: AcademicsData | null;
  staffAttendanceData: StaffAttendanceData | null;
  staffSelfService: boolean;
  availableViews: string[];
  onNavigate: (view: string) => void;
}) {
  const available = new Set(availableViews);
  const first = userName.split(/\s+/)[0] || "Administrator";
  const currentYear = configurationData?.academicYears.find(
    (year) => year.is_current,
  );
  const selectedCampusStudents = selectedCampusId
    ? studentData?.campusSummary?.find(
        (campus) => campus.campus_id === selectedCampusId,
      )
    : null;
  const activeStudents = selectedCampusId
    ? Number(selectedCampusStudents?.active ?? 0)
    : studentData?.summary.active ?? 0;
  const applicants = selectedCampusId
    ? Number(selectedCampusStudents?.applicants ?? 0)
    : studentData?.summary.applicants ?? 0;
  const archivedStudents = selectedCampusId
    ? Number(selectedCampusStudents?.archived ?? 0)
    : studentData?.summary.archived ?? 0;
  const activeCampuses =
    configurationData?.campuses.filter((campus) => campus.status === "active" && (!selectedCampusId || campus.id === selectedCampusId))
      .length ?? 0;
  const activeUsers =
    accessData?.users.filter((user) => user.status === "active").length ?? 0;
  const activeStaff = staffData?.summary.active ?? 0;
  const teachingStaff =
    staffData?.summary.teaching ?? teachersData?.teachers.length ?? 0;
  const attendance = staffAttendanceData?.summary;
  const attendanceMarked =
    (attendance?.present ?? 0) +
    (attendance?.absent ?? 0) +
    (attendance?.late ?? 0) +
    (attendance?.on_leave ?? 0);
  const attendanceRate = attendanceMarked
    ? Math.round(
        (((attendance?.present ?? 0) + (attendance?.late ?? 0)) /
          attendanceMarked) *
          100,
      )
    : null;
  const pendingApplications =
    admissionsData?.applications.filter((application) =>
      ["submitted", "draft", "approved"].includes(application.status),
    ).length ?? 0;
  const payrollPeriod =
    payrollData?.periods.find(
      (period) => String(period.id) === payrollData.selectedPeriodId,
    ) ?? payrollData?.periods[0];
  const payrollItems = payrollData?.items ?? [];
  const payrollPending = payrollItems.filter(
    (item) => !["paid", "void"].includes(String(item.status)),
  ).length;
  const pendingCorrections = staffAttendanceData?.corrections.filter(
    (item) => String(item.status) === "pending",
  ).length ?? 0;
  const missingAttendance = Math.max(0, (attendance?.total ?? 0) - attendanceMarked);
  const belongsToSelectedCampus = (campusId: unknown) =>
    !selectedCampusId || !campusId || String(campusId) === selectedCampusId;
  const activeClasses =
    academicsData?.classes.filter(
      (item) =>
        item.status === "active" &&
        !String(item.code ?? "").startsWith("DEMO-") &&
        belongsToSelectedCampus(item.campus_id),
    ).length ?? homeCampus?.classes ?? 0;
  const activeSections =
    academicsData?.sections.filter(
      (item) =>
        item.status === "active" &&
        !String(item.code ?? "").startsWith("DEMO-") &&
        (!selectedCampusId || String(item.campus_id) === selectedCampusId),
    ).length ?? homeCampus?.sections ?? 0;
  const activeSubjects =
    academicsData?.subjects.filter(
      (item) =>
        item.status === "active" &&
        !String(item.code ?? "").startsWith("DEMO-") &&
        belongsToSelectedCampus(item.campus_id),
    ).length ?? homeCampus?.subjects ?? 0;
  const metrics = (
    [
      [
        "Active students",
        activeStudents,
        `${applicants} applicants · ${archivedStudents} archived`,
        "🎓",
        "Students",
      ],
      [
        "School campuses",
        activeCampuses,
        "Active locations",
        "🏫",
        "Configuration",
      ],
      ["User accounts", activeUsers, "Active login accounts", "👥", "Access Control"],
      [
        "Academic year",
        currentYear?.name ?? homeCampus?.academicYear ?? "Not set",
        "Current session",
        "📅",
        "Configuration",
      ],
    ] as const
  ).filter(([label, , , , view]) => available.has(view) || (label === "Academic year" && !!homeCampus?.academicYear));
  // The directory's student rows are deliberately paginated; dashboard
  // distributions use the server-side campus aggregates instead of that page.
  const campusCounts = (studentData?.campusSummary ?? []).map((campus, index) => ({
    name: campus.name,
    count: Number(campus.active) || 0,
    total: Number(campus.total) || 0,
    applicants: Number(campus.applicants) || 0,
    archived: Number(campus.archived) || 0,
    color: accents[index % accents.length],
  }));
  const campusStudentTotal = Math.max(
    1,
    campusCounts.reduce((sum, campus) => sum + campus.count, 0),
  );
  const recentActivityByDay = (() => {
    const keyFor = (date: Date) => new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(date);
    const today = keyFor(new Date());
    const [year, month, day] = today.split("-").map(Number);
    const base = Date.UTC(year, month - 1, day);
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(base - (6 - index) * 86400000);
      const key = keyFor(date);
      return {
        key,
        label: new Intl.DateTimeFormat("en", { timeZone: "Asia/Karachi", weekday: "short" }).format(date),
        count: 0,
      };
    });
    const buckets = new Map(days.map((entry) => [entry.key, entry]));
    for (const log of securityData?.logs ?? []) {
      const entry = buckets.get(keyFor(new Date(Number(log.created_at))));
      if (entry) entry.count += 1;
    }
    return days;
  })();
  const maxRecentActivity = Math.max(1, ...recentActivityByDay.map((day) => day.count));
  const actionItems: { title: string; detail: string; icon: string; view: string; tone: string }[] = [];
  if (available.has("Admissions") && ((admissionsData?.summary.followups_due ?? 0) > 0 || pendingApplications > 0)) {
    actionItems.push({ title: `${admissionsData?.summary.followups_due ?? 0} admission follow-ups due`, detail: `${pendingApplications} applications in progress`, icon: "⏰", view: "Admissions", tone: "#d946ef" });
  }
  if (available.has("Staff Attendance") && (missingAttendance > 0 || pendingCorrections > 0)) {
    actionItems.push({ title: `${missingAttendance} staff attendance not marked`, detail: `${pendingCorrections} pending correction requests`, icon: "📋", view: "Staff Attendance", tone: "#f59e0b" });
  }
  if (available.has("Payroll") && payrollPending > 0) {
    actionItems.push({ title: `${payrollPending} payroll items pending`, detail: `Review ${payrollPeriod?.name ?? payrollPeriod?.period_month ?? "the selected period"}`, icon: "💳", view: "Payroll", tone: "#a78bfa" });
  }
  if (available.has("Security & Audit") && securityData && (securityData.summary.failed24h > 0 || securityData.summary.sensitive24h > 0)) {
    actionItems.push({ title: `${securityData.summary.failed24h} failed events in 24 hours`, detail: `${securityData.summary.sensitive24h} sensitive events recorded`, icon: "🛡️", view: "Security & Audit", tone: "#fb7185" });
  }
  const panel =
    "rounded-2xl border border-white/[.08] bg-[#090d1d]/95 shadow-[0_12px_34px_rgba(0,0,0,.22)]";
  const panelHeader =
    "home-panel-heading flex items-center justify-between border-b border-white/[.06] px-4 py-3";
  if (staffSelfService && staffAttendanceData) {
    const profile = staffAttendanceData.roster[0],
      month = staffAttendanceData.monthly[0] ?? {},
      todayStatus = profile?.status
        ? profile.status.replaceAll("_", " ")
        : "Not marked";
    const quickLinks = [
      ["Learning", "📖", "Your teaching activities and assigned learners"],
      ["Student Attendance", "📅", "Your assigned class registers"],
      ["Timetable", "🔳", "Your scheduled lessons and cover duties"],
      ["Assignments", "📝", "Your assigned learning work"],
      ["Staff Attendance", "🗓️", "Your attendance, leave and corrections"],
      ["Communication", "💬", "Messages and announcements"],
    ].filter(([view]) => available.has(view));
    return (
      <div className="home-dashboard w-full space-y-3.5"><PerformanceCards/>
        <header className="flex flex-wrap items-center justify-between gap-3 px-0.5 py-1">
          <div>
            <p className="text-xs text-violet-200/45">
              Welcome, {first} <span aria-hidden="true">👋</span>
            </p>
            <h1 className="mt-0.5 text-xl font-semibold text-white">
              Your staff workspace at {schoolName}
            </h1>
            <p className="mt-1 text-xs text-white/40">
              Only information and actions relevant to your account are shown.
            </p>
          </div>
          {available.has("Staff Attendance") && (
            <button
              className="rounded-lg border border-violet-400/25 bg-violet-500/10 px-3.5 py-2 text-sm font-medium text-violet-100 hover:bg-violet-500/20"
              onClick={() => onNavigate("Staff Attendance")}
            >
              Open attendance
            </button>
          )}
        </header>
        <section
          className="grid gap-3 md:grid-cols-2 xl:grid-cols-4"
          aria-label="My staff summary"
        >
          <article className={panel + " p-4"}>
            <small className="text-xs text-white/40">Employee number</small>
            <strong className="mt-2 block text-lg text-white">
              {profile?.employee_number ?? "Linked staff account"}
            </strong>
            <p className="mt-1 text-xs text-violet-300">
              {profile?.designation ?? "Staff member"}
            </p>
          </article>
          <article className={panel + " p-4"}>
            <small className="text-xs text-white/40">Today’s attendance</small>
            <strong className="mt-2 block text-lg capitalize text-white">
              {todayStatus}
            </strong>
            <p className="mt-1 text-xs text-emerald-400">
              {profile?.check_in
                ? "Check-in " + profile.check_in
                : "Awaiting attendance entry"}
            </p>
          </article>
          <article className={panel + " p-4"}>
            <small className="text-xs text-white/40">Present this month</small>
            <strong className="mt-2 block text-lg text-white">
              {String(month.present ?? 0)} days
            </strong>
            <p className="mt-1 text-xs text-white/35">
              {String(month.marked ?? 0)} recorded days
            </p>
          </article>
          <article className={panel + " p-4"}>
            <small className="text-xs text-white/40">Campus</small>
            <strong className="mt-2 block text-lg text-white">
              {profile?.campus_name ?? "Assigned campus"}
            </strong>
            <p className="mt-1 text-xs text-white/35">
              {profile?.department || "School staff"}
            </p>
          </article>
        </section>
        <section className="grid gap-3 lg:grid-cols-[1.1fr_.9fr]">
          <article className={`${panel} home-content-card`}>
            <div className={panelHeader}>
              <div>
                <h2 className="text-sm font-semibold text-white">
                  My monthly record
                </h2>
                <p className="mt-0.5 text-xs text-white/35">
                  {staffAttendanceData.month}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
              {[
                ["Present", month.present ?? 0, "#22c55e"],
                ["Late", month.late ?? 0, "#f59e0b"],
                ["Absent", month.absent ?? 0, "#ef4444"],
                ["Leave", month.on_leave ?? 0, "#8b5cf6"],
              ].map(([label, value, color]) => (
                <div
                  key={String(label)}
                  className="rounded-xl border border-white/[.06] bg-white/[.025] p-3"
                >
                  <b className="block text-xl" style={{ color: String(color) }}>
                    {String(value)}
                  </b>
                  <small className="text-xs text-white/40">
                    {String(label)}
                  </small>
                </div>
              ))}
            </div>
          </article>
          <article className={`${panel} home-content-card`}>
            <div className={panelHeader}>
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Quick access
                </h2>
                <p className="mt-0.5 text-xs text-white/35">
                  Your permitted modules
                </p>
              </div>
            </div>
            <div className="grid gap-2 p-4">
              {quickLinks.map(([view, icon, detail]) => (
                <button
                  key={view}
                  className="home-action-button flex items-center gap-3 rounded-xl border border-white/[.07] bg-white/[.025] p-3 text-left transition hover:border-violet-400/30 hover:bg-violet-500/10"
                  onClick={() => onNavigate(view)}
                >
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-violet-500/12 text-xl">
                    {icon}
                  </span>
                  <span>
                    <b className="block text-sm text-white">{view==="Staff Attendance"?"My Attendance":view}</b>
                    <small className="text-xs text-white/35">{detail}</small>
                  </span>
                </button>
              ))}
            </div>
          </article>
        </section>
        <aside className={panel + " px-5 py-4"}>
          <h2 className="text-sm font-semibold text-white">
            🔐 Private staff access
          </h2>
          <p className="mt-1 text-xs text-white/40">
            {
              "Attendance, corrections and leave records are restricted to your linked employee profile. Administrative staff records are not available to this account."
            }
          </p>
        </aside>
      </div>
    );
  }
  return (
    <div className="home-dashboard w-full space-y-3.5">
      <header className="flex flex-wrap items-center justify-between gap-3 px-0.5 py-1">
        <div>
          <p className="text-xs text-violet-200/45">
            Good morning, {first} <span aria-hidden="true">👋</span>
          </p>
          <h1 className="mt-0.5 text-xl font-semibold text-white">
            Here’s what’s happening at {schoolName} today.
          </h1>
        </div>
        {available.has("Students") && (
          <button
            className="rounded-lg border border-violet-400/25 bg-violet-500/10 px-3.5 py-2 text-sm font-medium text-violet-100 hover:bg-violet-500/20"
            onClick={() => onNavigate("Students")}
          >
            ＋ Add student
          </button>
        )}
      </header>

      <section
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
        aria-label="School summary"
      >
        {metrics.map(([label, value, detail, icon, view], index) => (
          <button
            className={`${panel} group overflow-hidden p-4 text-left transition hover:-translate-y-0.5 hover:border-violet-400/25`}
            style={{ background: `linear-gradient(135deg,${accents[index]}24,#101727 88%)`, borderColor: `${accents[index]}55` }}
            key={label}
            disabled={!available.has(view)}
            onClick={available.has(view) ? () => onNavigate(view) : undefined}
          >
            <div className="flex items-start justify-between">
              <div>
                <small className="text-sm font-medium text-white/75">
                  {label}
                </small>
                <strong className="mt-1 block truncate text-2xl font-semibold text-white">
                  {value}
                </strong>
              </div>
              <span
                className="grid h-9 w-9 place-items-center rounded-full text-base ring-1"
                style={{
                  color: accents[index],
                  background: `${accents[index]}15`,
                  boxShadow: `inset 0 0 0 1px ${accents[index]}55`,
                }}
              >
                {icon}
              </span>
            </div>
            <p className="mt-1 text-sm" style={{ color: accents[index] }}>
              <span className="text-white/65">{detail}</span>
            </p>
          </button>
        ))}
      </section>

      <section
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
        aria-label="Operational snapshot"
      >
        {available.has("Admissions") && (
          <button
            className={`${panel} p-4 text-left transition hover:-translate-y-0.5`}
            style={{ background: "linear-gradient(135deg,#57234b,#111827 88%)", borderColor: "#d946ef66" }}
            onClick={() => onNavigate("Admissions")}
          >
            <div className="flex items-center justify-between">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-fuchsia-500/15">
                🤝
              </span>
              <small className="rounded-full bg-fuchsia-500/10 px-2 py-1 text-[10px] text-fuchsia-200">
                Admissions
              </small>
            </div>
            <strong className="mt-3 block text-2xl text-white">
              {admissionsData?.summary.total ?? 0}
            </strong>
            <p className="mt-1 text-sm text-white/75">
              Total enquiries · {admissionsData?.summary.followups_due ?? 0}{" "}
              follow-ups due
            </p>
            <p className="mt-2 text-xs text-fuchsia-100/80">New {admissionsData?.summary.new_count ?? 0} · Contacted {admissionsData?.summary.contacted_count ?? 0} · Converted {admissionsData?.summary.converted_count ?? 0}</p>
          </button>
        )}
        {available.has("Staff") && (
          <button
            className={`${panel} p-4 text-left transition hover:-translate-y-0.5`}
            style={{ background: "linear-gradient(135deg,#123f35,#111827 88%)", borderColor: "#34d39966" }}
            onClick={() => onNavigate("Staff")}
          >
            <div className="flex items-center justify-between">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-500/15">
                🪪
              </span>
              <small className="rounded-full bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-200">
                Workforce
              </small>
            </div>
            <strong className="mt-3 block text-2xl text-white">
              {activeStaff}
            </strong>
            <p className="mt-1 text-sm text-white/75">
              Active staff · {teachingStaff} teaching · {Math.max(0, activeStaff - teachingStaff)} other roles
            </p>
          </button>
        )}
        {available.has("Staff Attendance") && (
          <button
            className={`${panel} p-4 text-left transition hover:-translate-y-0.5`}
            style={{ background: "linear-gradient(135deg,#4c3218,#111827 88%)", borderColor: "#f59e0b66" }}
            onClick={() => onNavigate("Staff Attendance")}
          >
            <div className="flex items-center justify-between">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-orange-500/15">
                🗓️
              </span>
              <small className="rounded-full bg-orange-500/10 px-2 py-1 text-[10px] text-orange-200">
                Today
              </small>
            </div>
            <strong className="mt-3 block text-2xl text-white">
              {attendanceRate === null ? "—" : `${attendanceRate}%`}
            </strong>
            <p className="mt-1 text-sm text-white/75">
              {attendance?.present ?? 0} present · {attendance?.late ?? 0} late · {attendance?.absent ?? 0} absent · {attendance?.on_leave ?? 0} on leave
            </p>
            <p className="mt-2 text-xs text-amber-100/75">{staffAttendanceData?.date ?? "Today"} · {missingAttendance} not marked</p>
          </button>
        )}
        {available.has("Payroll") && (
          <button
            className={`${panel} p-4 text-left transition hover:-translate-y-0.5`}
            style={{ background: "linear-gradient(135deg,#302359,#111827 88%)", borderColor: "#a78bfa66" }}
            onClick={() => onNavigate("Payroll")}
          >
            <div className="flex items-center justify-between">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-violet-500/15">
                💵
              </span>
              <small className="rounded-full bg-violet-500/10 px-2 py-1 text-[10px] text-violet-200">
                Payroll
              </small>
            </div>
            <strong className="mt-3 block text-2xl text-white">
              {payrollPending}
            </strong>
            <p className="mt-1 text-sm text-white/75">
              Unpaid or unprocessed items ·{" "}
              {String(
                payrollPeriod?.name ??
                  payrollPeriod?.period_month ??
                  "No active period",
              )}
            </p>
            <p className="mt-2 text-xs text-violet-100/75">Period status · {String(payrollPeriod?.status ?? "No payroll period")}</p>
          </button>
        )}
        {(available.has("Academics") || homeCampus) && (
          <button
            className={`${panel} p-4 text-left transition hover:-translate-y-0.5`}
            style={{ background: "linear-gradient(135deg,#123e59,#111827 88%)", borderColor: "#38bdf866" }}
            onClick={available.has("Academics") ? () => onNavigate("Academics") : undefined}
            disabled={!available.has("Academics")}
          >
            <div className="flex items-center justify-between">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-sky-500/15">🏫</span>
              <small className="rounded-full bg-sky-500/10 px-2 py-1 text-xs text-sky-100">Academics</small>
            </div>
            <strong className="mt-3 block text-2xl text-white">{activeClasses} classes</strong>
            <p className="mt-1 text-sm text-white/75">{activeSections} active sections · {activeSubjects} active subjects</p>
          </button>
        )}
      </section>

      <section className="grid gap-3 xl:grid-cols-[1.15fr_.85fr]">
        <article className={`${panel} home-content-card`}>
          <div className={panelHeader}>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Action centre
              </h2>
              <p className="mt-0.5 text-xs text-white/35">
                Important work that may need attention
              </p>
            </div>
            <span className="rounded-md border border-white/10 px-2.5 py-1.5 text-xs text-white/60">
              {actionItems.length ? `${actionItems.length} needs attention` : "All clear"}
            </span>
          </div>
          <div className="grid gap-2 p-4 sm:grid-cols-2">
            {actionItems.map((item) => <button key={item.title}
              className="home-action-button flex items-center gap-3 rounded-xl border p-3 text-left transition hover:-translate-y-0.5"
              style={{ borderColor: `${item.tone}55`, background: `linear-gradient(100deg,${item.tone}22,rgba(255,255,255,.025))` }}
              onClick={() => onNavigate(item.view)}>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-lg" style={{ background: `${item.tone}30` }}>{item.icon}</span>
              <span className="min-w-0 flex-1"><b className="block text-sm text-white">{item.title}</b><small className="text-sm text-white/65">{item.detail}</small></span>
              <span className="text-white/40" aria-hidden="true">›</span>
            </button>)}
            {!actionItems.length && <div className="rounded-xl border border-emerald-300/20 bg-gradient-to-r from-emerald-500/15 to-teal-500/5 p-4 text-sm text-emerald-100 sm:col-span-2">No outstanding follow-ups, attendance corrections, payroll items, or security alerts need attention.</div>}
          </div>
        </article>
        <article className={`${panel} home-content-card`}>
          <div className={panelHeader}>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Quick actions
              </h2>
              <p className="mt-0.5 text-xs text-white/35">
                Open frequent school workflows
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 p-4">
            {[
              ["Students", "＋", "New student"],
              ["Admissions", "🤝", "Admissions"],
              ["Student Attendance", "✓", "Mark attendance"],
              ["Fees", "₨", "Fee collection"],
              ["Communication", "✉", "Send message"],
              ["Reports", "▥", "View reports"],
            ]
              .filter(([view]) => available.has(view))
              .map(([view, icon, label]) => (
                <button
                  key={view}
                  className="home-quick-action rounded-xl border border-white/[.07] bg-white/[.025] p-3 text-left transition hover:border-violet-400/30 hover:bg-violet-500/10"
                  onClick={() => onNavigate(view)}
                >
                  <span className="mb-2 grid h-8 w-8 place-items-center rounded-lg bg-violet-500/12 text-violet-200">
                    {icon}
                  </span>
                  <b className="block text-xs text-white/70">{label}</b>
                </button>
              ))}
          </div>
        </article>
      </section>

      <FinancialDashboard onNavigate={onNavigate}/>
      <PerformanceCards/>

      {studentData && available.has("Students") && <section className="grid gap-3" aria-label="Student enrolment by campus">
        <article className={panel + " home-content-card"}>
          <div className={panelHeader}>
            <div>
              <h2 className="text-base font-semibold text-white">Students by campus</h2>
              <p className="mt-0.5 text-sm text-white/60">Summary cards follow the selected campus. Campus comparison below.</p>
            </div>
            {available.has("Students") && <button className="rounded-md border border-white/10 px-3 py-2 text-sm text-white/75 hover:text-white" onClick={() => onNavigate("Students")}>View directory</button>}
          </div>
          <div className="grid gap-3 p-4 sm:grid-cols-3">
            <div className="rounded-xl border border-violet-300/25 bg-gradient-to-br from-violet-500/20 to-[#090d1d]/50 p-4">
              <small className="text-sm text-violet-100/75">Active students</small>
              <strong className="mt-1 block text-3xl font-semibold text-violet-100">{activeStudents}</strong>
            </div>
            <div className="rounded-xl border border-amber-300/25 bg-gradient-to-br from-amber-500/15 to-[#090d1d]/50 p-4">
              <small className="text-sm text-amber-100/75">Applicants</small>
              <strong className="mt-1 block text-3xl font-semibold text-amber-100">{applicants}</strong>
            </div>
            <div className="rounded-xl border border-sky-300/25 bg-gradient-to-br from-sky-500/15 to-[#090d1d]/50 p-4">
              <small className="text-sm text-sky-100/75">Archived students</small>
              <strong className="mt-1 block text-3xl font-semibold text-sky-100">{archivedStudents}</strong>
            </div>
          </div>
          <div className="space-y-3 px-4 pb-4">
            {campusCounts.length ? campusCounts.map((campus) => {
              const share = Math.round((campus.count / campusStudentTotal) * 100);
              return <article key={campus.name} className="rounded-xl border border-white/10 bg-[#090d1d]/45 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <b className="text-white">{campus.name}</b>
                  <span className="text-white/65">{campus.count} active · {share}%</span>
                </div>
                <div className="mt-2 h-3 overflow-hidden rounded-full bg-white/10" role="img" aria-label={campus.name + ": " + campus.count + " active students, " + share + "% of active enrolment"}>
                  <div className="h-full rounded-full" style={{ width: String(share) + "%", minWidth: campus.count ? "4px" : 0, background: "linear-gradient(90deg," + campus.color + "," + campus.color + "99)" }}/>
                </div>
                <p className="mt-2 text-xs text-white/55">{campus.total} student records · {campus.applicants} applicants · {campus.archived} archived</p>
              </article>;
            }) : <p className="rounded-xl border border-dashed border-white/15 p-4 text-sm text-white/65">Campus totals are unavailable for this account.</p>}
          </div>
        </article>
      </section>}

      {securityData && available.has("Security & Audit") && <section className="grid gap-3 lg:grid-cols-[1.1fr_1fr_1fr]" aria-label="Activity and security">
        <article className={panel + " home-content-card"}>
          <div className={panelHeader}>
            <h2 className="text-base font-semibold text-white">Recent activity</h2>
            <button className="text-sm text-violet-200" onClick={() => onNavigate("Security & Audit")}>View audit log</button>
          </div>
          <div className="divide-y divide-white/[.06] px-4">
            {securityData.logs.slice(0, 4).map((log, index) => <div className="flex items-center gap-3 py-3" key={log.id}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-sm" style={{ background: accents[index % 4] + "22", color: accents[index % 4] }}>{log.action.includes("student") ? "🎓" : log.action.includes("campus") ? "🏫" : log.action.includes("user") ? "👤" : "🛡️"}</span>
              <div className="min-w-0 flex-1"><b className="block truncate text-sm font-medium capitalize text-white/85">{log.action.replaceAll(".", " ")}</b><small className="block truncate text-xs text-white/55">{log.actor_name ?? "System"} · {log.campus_name ?? "School-wide"}</small></div>
              <time className="text-xs text-white/50">{new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeZone: "Asia/Karachi" }).format(new Date(log.created_at))}</time>
            </div>)}
            {!securityData.logs.length && <p className="py-8 text-center text-sm text-white/60">No audit activity is recorded yet.</p>}
          </div>
        </article>
        <article className={panel + " home-content-card"}>
          <div className={panelHeader}><h2 className="text-base font-semibold text-white">Audit activity by day</h2><span className="text-sm text-white/60">Last 7 days</span></div>
          <div className="p-4">
            <p className="text-sm text-white/65">{securityData.summary.events24h} total events · {securityData.summary.failed24h} failed in the last 24 hours</p>
            <div className="mt-4 grid h-40 grid-cols-7 items-end gap-2" role="img" aria-label="Recent audit records by day for the last seven days">
              {recentActivityByDay.map((day, index) => <div key={day.key} className="flex h-full min-w-0 flex-col items-center justify-end gap-2" title={day.label + ": " + day.count + " audit records"}>
                <b className="text-xs text-white/75">{day.count}</b>
                <div className="w-full max-w-8 rounded-t-md" style={{ height: Math.max(5, (day.count / maxRecentActivity) * 96) + "px", background: "linear-gradient(180deg," + accents[index % accents.length] + "," + accents[index % accents.length] + "55)" }}/>
                <span className="text-xs text-white/60">{day.label}</span>
              </div>)}
            </div>
            <p className="mt-2 text-xs leading-5 text-white/45">Daily bars count audit records available to Home; the event total above is the system’s 24-hour summary.</p>
          </div>
        </article>
        <article className={panel + " home-content-card"}>
          <div className={panelHeader}><h2 className="text-base font-semibold text-white">Security & recovery</h2><span className="text-sm text-white/60">Live status</span></div>
          <div className="grid gap-2 p-4">
            <div className="rounded-xl border border-rose-300/25 bg-gradient-to-br from-rose-500/15 to-[#090d1d]/45 p-3"><small className="text-sm text-rose-100/75">Failed events · 24 hours</small><b className="mt-1 block text-2xl text-rose-100">{securityData.summary.failed24h}</b></div>
            <div className="rounded-xl border border-amber-300/25 bg-gradient-to-br from-amber-500/15 to-[#090d1d]/45 p-3"><small className="text-sm text-amber-100/75">Sensitive events · 24 hours</small><b className="mt-1 block text-2xl text-amber-100">{securityData.summary.sensitive24h}</b></div>
            <div className="rounded-xl border border-cyan-300/25 bg-gradient-to-br from-cyan-500/15 to-[#090d1d]/45 p-3"><small className="text-sm text-cyan-100/75">Last completed backup</small><b className="mt-1 block text-base text-cyan-100">{securityData.summary.lastBackupAt ? new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeZone: "Asia/Karachi" }).format(new Date(securityData.summary.lastBackupAt)) : "No completed backup recorded"}</b></div>
            {available.has("Monitoring") && <button className="rounded-lg border border-cyan-300/25 bg-cyan-500/10 px-3 py-2 text-sm font-semibold text-cyan-100" onClick={() => onNavigate("Monitoring")}>Open monitoring</button>}
          </div>
        </article>
      </section>}

      <aside className={`${panel} relative overflow-hidden px-5 py-4`}>
        <div className="absolute inset-y-0 right-0 w-64 bg-gradient-to-l from-violet-600/15 to-transparent" />
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              ✦ Secure workspace
            </h2>
            <p className="mt-1 text-xs text-white/40">
              Your menu contains only the modules assigned to your account.
            </p>
          </div>
          {available.has("Monitoring") ? (
            <button
              className="rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3.5 py-2 text-xs font-medium text-white"
              onClick={() => onNavigate("Monitoring")}
            >
              Open monitoring
            </button>
          ) : available.has("My Portal") ? (
            <button
              className="rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3.5 py-2 text-xs font-medium text-white"
              onClick={() => onNavigate("My Portal")}
            >
              Open my portal
            </button>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
