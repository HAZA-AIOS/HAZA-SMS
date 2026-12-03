import {loadReportIdentity,reportMoney} from "../../../lib/report-identity";
import {registerReport} from "../../../lib/register-report";
import {renderReport,reportTable} from "../../../lib/report-layout";
import { env } from "cloudflare:workers";
import { authorize } from "../../../lib/authorization";
import { safeMetadata } from "../../../lib/security";

import { operationalReports } from "../../../lib/operational-reports";
import { statementSearchSQL } from "../../../lib/student-statement-search";

export const dynamic = "force-dynamic";
type ReportMeta = {
  key: string;
  category: string;
  title: string;
  description: string;
  icon: string;
  permission: string;
  snapshot?: boolean;
};
type Column = {
  key: string;
  label: string;
  type?: "money" | "date" | "status";
};
const reports: ReportMeta[] = [
  {
    key: "admissions.list",
    category: "Admissions",
    title: "Admission List",
    description:
      "Applications, guardians, requested classes and current decisions.",
    icon: "🤝",
    permission: "admissions.report",
  },
  {
    key: "admissions.enquiries",
    category: "Admissions",
    title: "Enquiry & Follow-up List",
    description: "Admission leads, priorities and pending follow-up dates.",
    icon: "📨",
    permission: "admissions.report",
  },
  {
    key: "academics.enrollments",
    category: "Academics",
    title: "Enrollment List",
    description:
      "Student placement, roll number, class, section and academic year.",
    icon: "🎓",
    permission: "students.view",
  },
  {
    key: "academics.transfers",
    category: "Academics",
    title: "Transferred Students",
    description: "Campus and class transfer history with effective dates.",
    icon: "🔁",
    permission: "students.view",
  },
  {
    key: "academics.subjects",
    category: "Academics",
    title: "Subject List",
    description: "Active subjects and their teacher assignment coverage.",
    icon: "📚",
    permission: "academics.view",
  },
  {
    key: "academics.strength",
    category: "Academics",
    title: "Class Strength Detail",
    description: "Enrollment headcount and capacity by class and section.",
    icon: "👥",
    permission: "students.view",
  },
  {
    key: "academics.documents",
    category: "Academics",
    title: "Student Document Details",
    description: "Uploaded student documents and verification status.",
    icon: "📎",
    permission: "students.view",
  },
  {
    key: "staff.current",
    category: "Employees",
    title: "Current Employee List",
    description: "Active teaching, management and support employees.",
    icon: "🪪",
    permission: "staff.view",
  },
  {
    key: "staff.former",
    category: "Employees",
    title: "Former Employee List",
    description: "Archived or departed employees with leaving details.",
    icon: "📦",
    permission: "staff.view",
  },
  {
    key: "staff.contacts",
    category: "Employees",
    title: "Employee Contact List",
    description: "Current employee phone, email and emergency contacts.",
    icon: "☎️",
    permission: "staff.view",
  },
  {
    key: "staff.subjects",
    category: "Employees",
    title: "Employee Subject List",
    description: "Teacher subjects, classes, sections and weekly periods.",
    icon: "🧑‍🏫",
    permission: "teacher_assignments.view",
  },
  {
    key: "staff.documents",
    category: "Employees",
    title: "Employee Document Details",
    description: "Staff document register and verification status.",
    icon: "🗂️",
    permission: "staff.view",
  },
  {
    key: "assessment.results",
    category: "Assessment",
    title: "Assessment Result Sheet",
    description: "Student marks, percentage, grade and pass status.",
    icon: "🏅",
    permission: "examinations.view",
  },
  {
    key: "assessment.failed",
    category: "Assessment",
    title: "Assessment Fail Students",
    description: "Students below the configured passing requirement.",
    icon: "⚠️",
    permission: "examinations.view",
  },
  {
    key: "attendance.students",
    category: "Student Attendance",
    title: "Student Attendance Ledger",
    description: "Daily student attendance with class and section.",
    icon: "📅",
    permission: "student_attendance.report",
  },
  {
    key: "attendance.staff",
    category: "Employee Attendance",
    title: "Employee Attendance Ledger",
    description: "Daily staff status, check-in, check-out and worked time.",
    icon: "🗓️",
    permission: "staff_attendance.view",
  },
  {
    key: "attendance.late",
    category: "Employee Attendance",
    title: "Late Minutes Report",
    description: "Late arrivals and accumulated late minutes by employee.",
    icon: "⏱️",
    permission: "staff_attendance.view",
  },
  {
    key: "attendance.leave",
    category: "Employee Attendance",
    title: "Employee Leave History",
    description: "Leave requests, dates, type and approval status.",
    icon: "🌴",
    permission: "staff_leave.view",
  },
  {
    key: "fees.receipts",
    category: "Fee & Finance",
    title: "Fee Receipts",
    description: "Posted fee payments with receipt and payment method.",
    icon: "🧾",
    permission: "finance.reports",
  },
  {
    key: "fees.receivables",
    category: "Fee & Finance",
    title: "Fee Receivables",
    description: "Outstanding student invoices and overdue balances.",
    icon: "💰",
    permission: "finance.reports",
  },
  {
    key: "fees.collection",
    category: "Fee & Finance",
    title: "Daily Fee Collection",
    description: "Fee income received during the selected date range.",
    icon: "💵",
    permission: "finance.reports",
  },
  {
    key: "finance.expenses",
    category: "Fee & Finance",
    title: "Expense Report",
    description: "Posted expenses grouped by campus and category.",
    icon: "🪙",
    permission: "finance.reports",
  },
  {
    key: "finance.cashflow",
    category: "Fee & Finance",
    title: "Cash Flow Summary",
    description: "Combined fee inflows and expense outflows.",
    icon: "📈",
    permission: "finance.reports",
  },
  {
    key: "payroll.summary",
    category: "Payroll",
    title: "Payslip Summary",
    description: "Gross pay, deductions and net salary per employee.",
    icon: "💼",
    permission: "payroll.view",
  },
  {
    key: "payroll.salary",
    category: "Payroll",
    title: "Employee Salary Details",
    description: "Current salary profiles, components and payment method.",
    icon: "💳",
    permission: "payroll.view",
  },
  {
    key: "timetable.classes",
    category: "Timetable",
    title: "Current Class Timetable",
    description: "Class, subject, teacher, weekday and period schedule.",
    icon: "🔳",
    permission: "timetable.view",
  },
  {
    key: "communications.announcements",
    category: "Communication",
    title: "Announcements List",
    description: "Published and scheduled school announcements.",
    icon: "📢",
    permission: "communications.view",
  },
  ...operationalReports.map(({ key, category, title, description, icon, permission, snapshot }) =>
    ({ key, category, title, description, icon, permission, snapshot })),
  { key: "staff.profile", category: "Employees", title: "Individual Employee Report",
    description: "Find an employee and print their employment profile.", icon: "🪪", permission: "staff.view", snapshot: true },
  { key: "fees.statement", category: "Fee & Finance", title: "Student Fee Statement",
    description: "Find a student and open their complete printable statement, including historical ledger entries, invoices and receipts.",
    icon: "📄", permission: "fees.print", snapshot: true },
];
const iso = /^\d{4}-\d{2}-\d{2}$/;
const clean = (v: string | null, n = 80) => (v ?? "").trim().slice(0, n);
const csv = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;


async function runReport(
  key: string,
  organizationId: string,
  campusId: string,
  from: string,
  to: string,
  offset: number | null,
) {
  const bind = [organizationId, campusId, from, to] as const;
  let columns: Column[] = [],
    sql = "";
  switch (key) {
    case "admissions.list":
      columns = [
        { key: "application", label: "Application" },
        { key: "student", label: "Student" },
        { key: "guardian", label: "Guardian" },
        { key: "phone", label: "Phone" },
        { key: "campus", label: "Campus" },
        { key: "class", label: "Class" },
        { key: "status", label: "Status", type: "status" },
        { key: "submitted", label: "Submitted", type: "date" },
      ];
      sql = `SELECT a.application_number application,trim(a.child_first_name||' '||coalesce(a.child_last_name,'')) student,a.guardian_name guardian,a.primary_phone phone,c.name campus,coalesce(cl.name,'Not selected') class,a.status,coalesce(a.submitted_on,date(a.created_at/1000,'unixepoch')) submitted FROM admission_applications a JOIN campuses c ON c.id=a.campus_id LEFT JOIN classes cl ON cl.id=a.applying_class_id WHERE a.organization_id=?1 AND (?2='' OR a.campus_id=?2) AND date(a.created_at/1000,'unixepoch') BETWEEN ?3 AND ?4 ORDER BY a.created_at DESC`;
      break;
    case "admissions.enquiries":
      columns = [
        { key: "enquiry", label: "Enquiry" },
        { key: "student", label: "Student" },
        { key: "guardian", label: "Guardian" },
        { key: "phone", label: "Phone" },
        { key: "campus", label: "Campus" },
        { key: "priority", label: "Priority", type: "status" },
        { key: "status", label: "Status", type: "status" },
        { key: "follow_up", label: "Follow-up", type: "date" },
      ];
      sql = `SELECT e.enquiry_number enquiry,trim(e.child_first_name||' '||coalesce(e.child_last_name,'')) student,e.guardian_name guardian,e.primary_phone phone,c.name campus,e.priority,e.status,e.next_follow_up_on follow_up FROM admission_enquiries e JOIN campuses c ON c.id=e.campus_id WHERE e.organization_id=?1 AND (?2='' OR e.campus_id=?2) AND date(e.created_at/1000,'unixepoch') BETWEEN ?3 AND ?4 ORDER BY e.created_at DESC`;
      break;
    case "academics.enrollments":
      columns = [
        { key: "admission", label: "Admission No." },
        { key: "student", label: "Student" },
        { key: "campus", label: "Campus" },
        { key: "academic_year", label: "Academic Year" },
        { key: "class", label: "Class" },
        { key: "section", label: "Section" },
        { key: "roll_number", label: "Roll No." },
        { key: "status", label: "Status", type: "status" },
      ];
      sql = `SELECT s.admission_number admission,trim(s.first_name||' '||coalesce(s.last_name,'')) student,c.name campus,y.name academic_year,coalesce(g.name||' · ','')||coalesce(cl.name,'Not assigned') class,coalesce(sec.name,'—') section,coalesce(e.roll_number,'—') roll_number,e.status FROM enrollments e JOIN students s ON s.id=e.student_id JOIN campuses c ON c.id=e.campus_id JOIN academic_years y ON y.id=e.academic_year_id LEFT JOIN classes cl ON cl.id=e.class_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id LEFT JOIN sections sec ON sec.id=e.section_id WHERE e.organization_id=?1 AND (?2='' OR e.campus_id=?2) AND coalesce(e.enrolled_on,date(e.created_at/1000,'unixepoch')) BETWEEN ?3 AND ?4 ORDER BY c.name,cl.sort_order,sec.name,s.first_name`;
      break;
    case "academics.transfers":
      columns = [
        { key: "student", label: "Student" },
        { key: "admission", label: "Admission No." },
        { key: "from_campus", label: "From Campus" },
        { key: "to_campus", label: "To Campus" },
        { key: "from_class", label: "From Class" },
        { key: "to_class", label: "To Class" },
        { key: "effective_on", label: "Effective", type: "date" },
        { key: "reason", label: "Reason" },
      ];
      sql = `SELECT trim(s.first_name||' '||coalesce(s.last_name,'')) student,s.admission_number admission,coalesce(fc.name,'—') from_campus,coalesce(tc.name,'—') to_campus,coalesce(fcl.name,'—') from_class,coalesce(tcl.name,'—') to_class,e.effective_on,coalesce(e.reason,'—') reason FROM enrollment_events e JOIN students s ON s.id=e.student_id LEFT JOIN campuses fc ON fc.id=e.from_campus_id LEFT JOIN campuses tc ON tc.id=e.to_campus_id LEFT JOIN classes fcl ON fcl.id=e.from_class_id LEFT JOIN classes tcl ON tcl.id=e.to_class_id WHERE e.organization_id=?1 AND (?2='' OR e.from_campus_id=?2 OR e.to_campus_id=?2) AND e.effective_on BETWEEN ?3 AND ?4 AND e.event_type LIKE '%transfer%' ORDER BY e.effective_on DESC`;
      break;
    case "academics.subjects":
      columns = [
        { key: "code", label: "Code" },
        { key: "subject", label: "Subject" },
        { key: "type", label: "Type" },
        { key: "campus", label: "Campus" },
        { key: "teachers", label: "Assigned Teachers" },
        { key: "status", label: "Status", type: "status" },
      ];
      sql = `SELECT s.code,s.name subject,s.subject_type type,coalesce(c.name,'All campuses') campus,count(DISTINCT a.staff_id) teachers,s.status FROM subjects s LEFT JOIN campuses c ON c.id=s.campus_id LEFT JOIN teacher_subject_assignments a ON a.subject_id=s.id AND a.status='active' WHERE s.organization_id=?1 AND (?2='' OR s.campus_id IS NULL OR s.campus_id=?2) GROUP BY s.id ORDER BY s.name`;
      break;
    case "academics.strength":
      columns = [
        { key: "campus", label: "Campus" },
        { key: "grade", label: "Grade Level" },
        { key: "class", label: "Class / Batch" },
        { key: "section", label: "Section" },
        { key: "students", label: "Students" },
        { key: "capacity", label: "Capacity" },
        { key: "available", label: "Available" },
      ];
      sql = `SELECT cp.name campus,coalesce(g.name,'—') grade,cl.name class,coalesce(sec.name,'All sections') section,count(e.id) students,coalesce(sec.capacity,cl.capacity,0) capacity,max(coalesce(sec.capacity,cl.capacity,0)-count(e.id),0) available FROM classes cl JOIN campuses cp ON cp.id=cl.campus_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id LEFT JOIN sections sec ON sec.class_id=cl.id AND sec.status='active' LEFT JOIN enrollments e ON e.class_id=cl.id AND e.status='active' AND (sec.id IS NULL OR e.section_id=sec.id) WHERE cl.organization_id=?1 AND (?2='' OR cl.campus_id=?2) GROUP BY cl.id,sec.id ORDER BY cp.name,g.sort_order,cl.sort_order,sec.name`;
      break;
    case "academics.documents":
      columns = [
        { key: "student", label: "Student" },
        { key: "admission", label: "Admission No." },
        { key: "campus", label: "Campus" },
        { key: "type", label: "Document Type" },
        { key: "title", label: "Title" },
        { key: "verification", label: "Verification", type: "status" },
        { key: "expires", label: "Expires", type: "date" },
      ];
      sql = `SELECT trim(s.first_name||' '||coalesce(s.last_name,'')) student,s.admission_number admission,c.name campus,d.document_type type,d.title,d.verification_status verification,coalesce(d.expires_on,'—') expires FROM student_documents d JOIN students s ON s.id=d.student_id JOIN campuses c ON c.id=s.home_campus_id WHERE d.organization_id=?1 AND (?2='' OR s.home_campus_id=?2) AND date(d.created_at/1000,'unixepoch') BETWEEN ?3 AND ?4 ORDER BY s.first_name,d.document_type`;
      break;
    case "staff.current":
    case "staff.former":
      columns = [
        { key: "employee", label: "Employee No." },
        { key: "name", label: "Employee" },
        { key: "campus", label: "Campus" },
        { key: "designation", label: "Designation" },
        { key: "category", label: "Category" },
        { key: "joined", label: "Joined", type: "date" },
        { key: "status", label: "Status", type: "status" },
      ];
      sql = `SELECT s.employee_number employee,trim(s.first_name||' '||coalesce(s.last_name,'')) name,c.name campus,s.designation,s.staff_category category,s.joined_on joined,s.status FROM staff s JOIN campuses c ON c.id=s.campus_id WHERE s.organization_id=?1 AND (?2='' OR s.campus_id=?2) AND ${key === "staff.current" ? "s.status='active'" : "s.status!='active'"} ORDER BY s.first_name,s.last_name`;
      break;
    case "staff.contacts":
      columns = [
        { key: "employee", label: "Employee No." },
        { key: "name", label: "Employee" },
        { key: "campus", label: "Campus" },
        { key: "phone", label: "Phone" },
        { key: "email", label: "Email" },
        { key: "emergency", label: "Emergency Contact" },
        { key: "emergency_phone", label: "Emergency Phone" },
      ];
      sql = `SELECT s.employee_number employee,trim(s.first_name||' '||coalesce(s.last_name,'')) name,c.name campus,s.phone,coalesce(s.email,'—') email,coalesce(s.emergency_contact_name,'—') emergency,coalesce(s.emergency_contact_phone,'—') emergency_phone FROM staff s JOIN campuses c ON c.id=s.campus_id WHERE s.organization_id=?1 AND (?2='' OR s.campus_id=?2) AND s.status='active' ORDER BY s.first_name`;
      break;
    case "staff.subjects":
      columns = [
        { key: "employee", label: "Employee" },
        { key: "subject", label: "Subject" },
        { key: "class", label: "Class" },
        { key: "section", label: "Section" },
        { key: "campus", label: "Campus" },
        { key: "periods", label: "Weekly Periods" },
      ];
      sql = `SELECT trim(st.first_name||' '||coalesce(st.last_name,'')) employee,su.name subject,cl.name class,coalesce(sec.name,'All') section,c.name campus,a.weekly_periods periods FROM teacher_subject_assignments a JOIN staff st ON st.id=a.staff_id JOIN subjects su ON su.id=a.subject_id JOIN classes cl ON cl.id=a.class_id LEFT JOIN sections sec ON sec.id=a.section_id JOIN campuses c ON c.id=a.campus_id WHERE a.organization_id=?1 AND (?2='' OR a.campus_id=?2) AND a.status='active' ORDER BY st.first_name,cl.sort_order,su.name`;
      break;
    case "staff.documents":
      columns = [
        { key: "employee", label: "Employee" },
        { key: "number", label: "Employee No." },
        { key: "campus", label: "Campus" },
        { key: "type", label: "Type" },
        { key: "title", label: "Title" },
        { key: "verification", label: "Verification", type: "status" },
        { key: "expires", label: "Expires", type: "date" },
      ];
      sql = `SELECT trim(s.first_name||' '||coalesce(s.last_name,'')) employee,s.employee_number number,c.name campus,d.document_type type,d.title,d.verification_status verification,coalesce(d.expires_on,'—') expires FROM staff_documents d JOIN staff s ON s.id=d.staff_id JOIN campuses c ON c.id=s.campus_id WHERE d.organization_id=?1 AND (?2='' OR s.campus_id=?2) AND date(d.created_at/1000,'unixepoch') BETWEEN ?3 AND ?4 ORDER BY s.first_name,d.document_type`;
      break;
    case "assessment.results":
    case "assessment.failed":
      columns = [
        { key: "assessment", label: "Assessment" },
        { key: "student", label: "Student" },
        { key: "admission", label: "Admission No." },
        { key: "class", label: "Class" },
        { key: "subject", label: "Subject" },
        { key: "marks", label: "Marks" },
        { key: "percentage", label: "Percentage" },
        { key: "grade", label: "Grade" },
        { key: "result", label: "Result", type: "status" },
      ];
      sql = `SELECT a.title assessment,trim(s.first_name||' '||coalesce(s.last_name,'')) student,s.admission_number admission,cl.name class,su.name subject,coalesce(m.obtained_marks,'Absent')||' / '||a.maximum_marks marks,coalesce(round(m.percentage,1)||'%','—') percentage,coalesce(m.grade_label,'—') grade,CASE WHEN m.is_absent=1 THEN 'absent' WHEN m.is_passing=1 THEN 'pass' ELSE 'fail' END result FROM assessment_marks m JOIN assessments a ON a.id=m.assessment_id JOIN students s ON s.id=m.student_id JOIN classes cl ON cl.id=a.class_id JOIN subjects su ON su.id=a.subject_id WHERE m.organization_id=?1 AND (?2='' OR m.campus_id=?2) AND a.assessment_date BETWEEN ?3 AND ?4 ${key === "assessment.failed" ? "AND coalesce(m.is_passing,0)=0" : ""} ORDER BY a.assessment_date DESC,cl.sort_order,s.first_name`;
      break;
    case "attendance.students":
      columns = [
        { key: "date", label: "Date", type: "date" },
        { key: "student", label: "Student" },
        { key: "admission", label: "Admission No." },
        { key: "campus", label: "Campus" },
        { key: "class", label: "Class" },
        { key: "section", label: "Section" },
        { key: "status", label: "Status", type: "status" },
        { key: "remarks", label: "Remarks" },
      ];
      sql = `SELECT r.attendance_date date,trim(st.first_name||' '||coalesce(st.last_name,'')) student,st.admission_number admission,cp.name campus,cl.name class,coalesce(sec.name,'—') section,r.status,coalesce(r.remarks,'—') remarks FROM student_attendance_records r JOIN student_attendance_sessions ss ON ss.id=r.session_id JOIN students st ON st.id=r.student_id JOIN campuses cp ON cp.id=ss.campus_id JOIN classes cl ON cl.id=ss.class_id LEFT JOIN sections sec ON sec.id=ss.section_id WHERE r.organization_id=?1 AND (?2='' OR ss.campus_id=?2) AND r.attendance_date BETWEEN ?3 AND ?4 ORDER BY r.attendance_date DESC,cl.sort_order,st.first_name`;
      break;
    case "attendance.staff":
    case "attendance.late":
      columns = [
        { key: "date", label: "Date", type: "date" },
        { key: "employee", label: "Employee" },
        { key: "number", label: "Employee No." },
        { key: "campus", label: "Campus" },
        { key: "status", label: "Status", type: "status" },
        { key: "check_in", label: "Check In" },
        { key: "check_out", label: "Check Out" },
        { key: "late_minutes", label: "Late Minutes" },
      ];
      sql = `SELECT a.attendance_date date,trim(s.first_name||' '||coalesce(s.last_name,'')) employee,s.employee_number number,c.name campus,a.status,coalesce(a.check_in,'—') check_in,coalesce(a.check_out,'—') check_out,a.late_minutes FROM staff_attendance a JOIN staff s ON s.id=a.staff_id JOIN campuses c ON c.id=a.campus_id WHERE a.organization_id=?1 AND (?2='' OR a.campus_id=?2) AND a.attendance_date BETWEEN ?3 AND ?4 ${key === "attendance.late" ? "AND a.late_minutes>0" : ""} ORDER BY a.attendance_date DESC,s.first_name`;
      break;
    case "attendance.leave":
      columns = [
        { key: "employee", label: "Employee" },
        { key: "campus", label: "Campus" },
        { key: "leave_type", label: "Leave Type" },
        { key: "starts", label: "Starts", type: "date" },
        { key: "ends", label: "Ends", type: "date" },
        { key: "days", label: "Days" },
        { key: "status", label: "Status", type: "status" },
        { key: "reason", label: "Reason" },
      ];
      sql = `SELECT trim(s.first_name||' '||coalesce(s.last_name,'')) employee,c.name campus,l.name leave_type,r.starts_on starts,r.ends_on ends,r.total_days days,r.status,r.reason FROM staff_leave_requests r JOIN staff s ON s.id=r.staff_id JOIN campuses c ON c.id=r.campus_id JOIN leave_types l ON l.id=r.leave_type_id WHERE r.organization_id=?1 AND (?2='' OR r.campus_id=?2) AND r.starts_on<=?4 AND r.ends_on>=?3 ORDER BY r.starts_on DESC`;
      break;
    case "fees.receipts":
    case "fees.collection":
      columns = [
        { key: "date", label: "Date", type: "date" },
        { key: "receipt", label: "Receipt" },
        { key: "student", label: "Student" },
        { key: "admission", label: "Admission No." },
        { key: "campus", label: "Campus" },
        { key: "method", label: "Method" },
        { key: "amount", label: "Amount", type: "money" },
        { key: "status", label: "Status", type: "status" },
      ];
      sql = `SELECT p.payment_date date,p.receipt_number receipt,trim(s.first_name||' '||coalesce(s.last_name,'')) student,s.admission_number admission,c.name campus,p.payment_method method,p.amount,p.status FROM fee_payments p JOIN students s ON s.id=p.student_id JOIN campuses c ON c.id=p.campus_id WHERE p.organization_id=?1 AND (?2='' OR p.campus_id=?2) AND p.payment_date BETWEEN ?3 AND ?4 AND p.status='posted' ORDER BY p.payment_date DESC,p.receipt_number`;
      break;
    case "fees.receivables":
      columns = [
        { key: "invoice", label: "Invoice" },
        { key: "student", label: "Student" },
        { key: "admission", label: "Admission No." },
        { key: "campus", label: "Campus" },
        { key: "month", label: "Billing Month" },
        { key: "due", label: "Due Date", type: "date" },
        { key: "total", label: "Total", type: "money" },
        { key: "paid", label: "Paid", type: "money" },
        { key: "balance", label: "Balance", type: "money" },
        { key: "status", label: "Status", type: "status" },
      ];
      sql = `SELECT i.invoice_number invoice,trim(s.first_name||' '||coalesce(s.last_name,'')) student,s.admission_number admission,c.name campus,i.billing_month month,i.due_on due,i.total_amount total,i.paid_amount paid,i.balance_amount balance,i.status FROM fee_invoices i JOIN students s ON s.id=i.student_id JOIN campuses c ON c.id=i.campus_id WHERE i.organization_id=?1 AND (?2='' OR i.campus_id=?2) AND i.due_on BETWEEN ?3 AND ?4 AND i.balance_amount>0 ORDER BY i.due_on,s.first_name`;
      break;
    case "finance.expenses":
      columns = [
        { key: "date", label: "Date", type: "date" },
        { key: "campus", label: "Campus" },
        { key: "category", label: "Category" },
        { key: "payee", label: "Payee" },
        { key: "description", label: "Description" },
        { key: "method", label: "Method" },
        { key: "amount", label: "Amount", type: "money" },
        { key: "status", label: "Status", type: "status" },
      ];
      sql = `SELECT e.expense_date date,c.name campus,ec.name category,e.payee,e.description,e.payment_method method,e.amount,e.status FROM expenses e JOIN campuses c ON c.id=e.campus_id JOIN expense_categories ec ON ec.id=e.category_id WHERE e.organization_id=?1 AND (?2='' OR e.campus_id=?2) AND e.expense_date BETWEEN ?3 AND ?4 ORDER BY e.expense_date DESC`;
      break;
    case "finance.cashflow":
      columns = [
        { key: "date", label: "Date", type: "date" },
        { key: "type", label: "Type" },
        { key: "reference", label: "Reference" },
        { key: "party", label: "Party" },
        { key: "campus", label: "Campus" },
        { key: "inflow", label: "Inflow", type: "money" },
        { key: "outflow", label: "Outflow", type: "money" },
      ];
      sql = `SELECT p.payment_date date,'Fee receipt' type,p.receipt_number reference,trim(s.first_name||' '||coalesce(s.last_name,'')) party,c.name campus,p.amount inflow,0 outflow FROM fee_payments p JOIN students s ON s.id=p.student_id JOIN campuses c ON c.id=p.campus_id WHERE p.organization_id=?1 AND (?2='' OR p.campus_id=?2) AND p.payment_date BETWEEN ?3 AND ?4 AND p.status='posted' UNION ALL SELECT i.income_date date,'Other income' type,coalesce(i.reference_number,'—') reference,i.received_from party,c.name campus,i.amount inflow,0 outflow FROM income_entries i JOIN campuses c ON c.id=i.campus_id WHERE i.organization_id=?1 AND (?2='' OR i.campus_id=?2) AND i.income_date BETWEEN ?3 AND ?4 AND i.status='posted' UNION ALL SELECT e.expense_date date,'Expense' type,coalesce(e.reference_number,'—') reference,e.payee party,c.name campus,0 inflow,e.amount outflow FROM expenses e JOIN campuses c ON c.id=e.campus_id WHERE e.organization_id=?1 AND (?2='' OR e.campus_id=?2) AND e.expense_date BETWEEN ?3 AND ?4 AND e.status='posted' ORDER BY date DESC`;
      break;
    case "payroll.summary":
      columns = [
        { key: "period", label: "Period" },
        { key: "employee", label: "Employee" },
        { key: "number", label: "Employee No." },
        { key: "campus", label: "Campus" },
        { key: "gross", label: "Gross", type: "money" },
        { key: "deductions", label: "Deductions", type: "money" },
        { key: "net", label: "Net Salary", type: "money" },
        { key: "status", label: "Status", type: "status" },
      ];
      sql = `SELECT p.name period,trim(s.first_name||' '||coalesce(s.last_name,'')) employee,s.employee_number number,c.name campus,i.base_salary+i.earnings gross,i.deductions+i.absence_deduction deductions,i.net_salary net,i.status FROM payroll_items i JOIN payroll_periods p ON p.id=i.payroll_period_id JOIN staff s ON s.id=i.staff_id JOIN campuses c ON c.id=i.campus_id WHERE i.organization_id=?1 AND (?2='' OR i.campus_id=?2) AND p.ends_on BETWEEN ?3 AND ?4 ORDER BY p.period_month DESC,s.first_name`;
      break;
    case "payroll.salary":
      columns = [
        { key: "employee", label: "Employee" },
        { key: "number", label: "Employee No." },
        { key: "campus", label: "Campus" },
        { key: "designation", label: "Designation" },
        { key: "base", label: "Base Salary", type: "money" },
        { key: "earnings", label: "Earnings", type: "money" },
        { key: "deductions", label: "Deductions", type: "money" },
        { key: "method", label: "Method" },
        { key: "effective", label: "Effective", type: "date" },
      ];
      sql = `SELECT trim(s.first_name||' '||coalesce(s.last_name,'')) employee,s.employee_number number,c.name campus,s.designation,a.base_salary base,coalesce(sum(CASE WHEN sc.component_type='earning' THEN x.value ELSE 0 END),0) earnings,coalesce(sum(CASE WHEN sc.component_type='deduction' THEN x.value ELSE 0 END),0) deductions,a.payment_method method,a.effective_from effective FROM staff_salary_assignments a JOIN staff s ON s.id=a.staff_id JOIN campuses c ON c.id=a.campus_id LEFT JOIN staff_salary_components x ON x.salary_assignment_id=a.id LEFT JOIN salary_components sc ON sc.id=x.component_id WHERE a.organization_id=?1 AND (?2='' OR a.campus_id=?2) AND a.status='active' GROUP BY a.id ORDER BY s.first_name`;
      break;
    case "timetable.classes":
      columns = [
        { key: "campus", label: "Campus" },
        { key: "class", label: "Class" },
        { key: "section", label: "Section" },
        { key: "day", label: "Day" },
        { key: "period", label: "Period" },
        { key: "time", label: "Time" },
        { key: "subject", label: "Subject" },
        { key: "teacher", label: "Teacher" },
        { key: "room", label: "Room" },
      ];
      sql = `SELECT c.name campus,cl.name class,coalesce(sec.name,'All') section,CASE t.weekday WHEN 1 THEN 'Monday' WHEN 2 THEN 'Tuesday' WHEN 3 THEN 'Wednesday' WHEN 4 THEN 'Thursday' WHEN 5 THEN 'Friday' WHEN 6 THEN 'Saturday' ELSE 'Sunday' END day,p.name period,p.starts_at||'–'||p.ends_at time,coalesce(su.name,'—') subject,coalesce(trim(st.first_name||' '||coalesce(st.last_name,'')),'—') teacher,coalesce(t.room_name,'—') room FROM timetable_entries t JOIN campuses c ON c.id=t.campus_id JOIN classes cl ON cl.id=t.class_id LEFT JOIN sections sec ON sec.id=t.section_id JOIN timetable_periods p ON p.id=t.period_id LEFT JOIN subjects su ON su.id=t.subject_id LEFT JOIN staff st ON st.id=t.staff_id WHERE t.organization_id=?1 AND (?2='' OR t.campus_id=?2) AND t.status='active' ORDER BY c.name,cl.sort_order,sec.name,t.weekday,p.period_number`;
      break;
    case "communications.announcements":
      columns = [
        { key: "title", label: "Title" },
        { key: "campus", label: "Campus" },
        { key: "audience", label: "Audience" },
        { key: "priority", label: "Priority", type: "status" },
        { key: "status", label: "Status", type: "status" },
        { key: "published", label: "Published" },
        { key: "expires", label: "Expires" },
      ];
      sql = `SELECT a.title,coalesce(c.name,'All campuses') campus,a.audience,a.priority,a.status,CASE WHEN a.published_at IS NULL THEN '—' ELSE datetime(a.published_at/1000,'unixepoch') END published,CASE WHEN a.expires_at IS NULL THEN '—' ELSE datetime(a.expires_at/1000,'unixepoch') END expires FROM communication_announcements a LEFT JOIN campuses c ON c.id=a.campus_id WHERE a.organization_id=?1 AND (?2='' OR a.campus_id IS NULL OR a.campus_id=?2) AND date(a.created_at/1000,'unixepoch') BETWEEN ?3 AND ?4 ORDER BY a.created_at DESC`;
      break;
    default: {
      const definition = operationalReports.find(r => r.key === key);
      if (!definition) throw new Error("Unknown report");
      columns = definition.columns;
      sql = definition.sql;
    }
  }
  const usedBindings = (sql.match(/\?[1-4]/g) ?? []).map((value) =>
    Number(value.slice(1)),
  );
  const bindingCount = usedBindings.length ? Math.max(...usedBindings) : 0;
  const result = await env.DB.prepare(sql + (offset === null ? "" : ` LIMIT 101 OFFSET ${offset}`))
    .bind(...bind.slice(0, bindingCount))
    .all<Record<string, unknown>>();
  return { columns, rows: offset === null ? result.results : result.results.slice(0,100), hasMore: offset !== null && result.results.length>100 };
}

export async function GET(request: Request) {
  const url = new URL(request.url),
    key = clean(url.searchParams.get("key"), 60),
    format = clean(url.searchParams.get("format"), 10) || "json";
  const auth = await authorize(
    key && format !== "json" ? "reports.export" : "reports.view",
  );
  if (!auth || auth.personalParent || auth.personalStudent)
    return Response.json(
      { error: "You do not have permission to access reports." },
      { status: 403 },
    );
  const available = reports.filter((r) => auth.permissions.has(r.permission));
  const campuses = auth.campuses.filter(c => auth.activeCampusId ? c.id===auth.activeCampusId : auth.organizationWide);
  if (!key) {
    const years = await env.DB.prepare(
      "SELECT id,name,is_current FROM academic_years WHERE organization_id=?1 ORDER BY starts_on DESC",
    )
      .bind(auth.organizationId)
      .all();
    const settings=await env.DB.prepare("SELECT currency FROM organization_settings WHERE organization_id=?1").bind(auth.organizationId).first<{currency:string}>();
    return Response.json(
      {
        currency:settings?.currency||"", reports: available,
        campuses,
        defaultCampusId: auth.activeCampusId,
        allCampuses: auth.organizationWide && !auth.activeCampusId,
        academicYears: years.results,
        canExport: auth.permissions.has("reports.export"),
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  }
  const report = available.find((r) => r.key === key);
  if (!report)
    return Response.json(
      { error: "This report is unavailable for your role." },
      { status: 403 },
    );
  const requestedCampus = clean(url.searchParams.get("campusId"));
  const campusId = auth.activeCampusId || (auth.organizationWide ? requestedCampus : "");
  if(requestedCampus && auth.activeCampusId && requestedCampus!==auth.activeCampusId)return Response.json({error:"Campus access denied."},{status:403});
  if (!auth.organizationWide && (!campusId || (requestedCampus && requestedCampus !== campusId))) return Response.json({error:"Campus access denied."},{status:403});
  if (campusId && !auth.allowedCampusIds.has(campusId))
    return Response.json({ error: "Campus access denied." }, { status: 403 });
  const offsetParam = Number(url.searchParams.get("offset") || 0);
  const offset = Number.isSafeInteger(offsetParam) && offsetParam >= 0 ? offsetParam : 0;
  if(key==="staff.profile"){
    if(format==="json"){
      const q=clean(url.searchParams.get("q"),140);
      const matches=await env.DB.prepare(`SELECT s.id,trim(s.first_name||' '||coalesce(s.last_name,'')) name,s.employee_number number,
        s.status,s.campus_id,c.name campus FROM staff s JOIN campuses c ON c.id=s.campus_id AND c.organization_id=s.organization_id
        WHERE s.organization_id=?1 AND (?2='' OR s.campus_id=?2) AND (?3='' OR instr(lower(s.first_name||' '||coalesce(s.last_name,'')||' '||s.employee_number),lower(?3))>0)
        ORDER BY s.first_name,s.last_name,s.id LIMIT 26 OFFSET ?4`).bind(auth.organizationId,campusId,q,offset).all();
      return Response.json({people:matches.results.slice(0,25),hasMore:matches.results.length>25},{headers:{"cache-control":"private, no-store"}});
    }
    if(format!=="print")return Response.json({error:"Select an employee to print their profile."},{status:400});
    const id=clean(url.searchParams.get("employeeId"));
    const person=await env.DB.prepare(`SELECT id,campus_id,employee_number,trim(first_name||' '||coalesce(last_name,'')) name,
      joined_on,designation,department,staff_category,status,photo_asset_id,employment_type FROM staff
      WHERE organization_id=?1 AND id=?2 AND (?3='' OR campus_id=?3)`).bind(auth.organizationId,id,campusId).first<Record<string,string>>();
    if(!person || !auth.allowedCampusIds.has(person.campus_id))return new Response("Employee not found",{status:404});
    const identity=await loadReportIdentity(env.DB,auth.organizationId,person.campus_id);
    const html=renderReport({identity,layout:"employee",title:report.title,photoId:person.photo_asset_id,
      facts:[["Joining date",person.joined_on],["Employee name",person.name],["Guardian name",""],["Designation",person.designation]],
      values:[["Employee no.",person.employee_number],["Department",person.department],["Status",person.status]],
      content:reportTable(["Employment detail","Value"],[["Employment type",person.employment_type],["Staff category",person.staff_category]])});
    await env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES(?1,?2,?3,?4,'report.export','staff',?5,'success')").bind(crypto.randomUUID(),auth.organizationId,person.campus_id,auth.userId,id).run();
    return new Response(html,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"private, no-store"}});
  }
  if (key === "fees.statement") {
    if (format !== "json") return Response.json({error:"Select a student to open their statement."},{status:400});
    const matches = await env.DB.prepare(statementSearchSQL).bind(auth.organizationId,campusId,clean(url.searchParams.get("q"),140),offset).all();
    return Response.json({students:matches.results.slice(0,25),hasMore:matches.results.length>25},
      {headers:{"cache-control":"private, no-store"}});
  }
  const today = new Date().toISOString().slice(0, 10),
    from = iso.test(url.searchParams.get("from") ?? "")
      ? url.searchParams.get("from")!
      : `${today.slice(0, 4)}-01-01`,
    to = iso.test(url.searchParams.get("to") ?? "")
      ? url.searchParams.get("to")!
      : today;
  if (!report.snapshot && to < from)
    return Response.json(
      { error: "The end date must not be before the start date." },
      { status: 400 },
    );
  const data = await runReport(key, auth.organizationId, campusId, from, to, format === "json" ? offset : null);
  if (format === "json")
    return Response.json(
      { report, filters: { campusId, from, to }, ...data },
      { headers: { "cache-control": "private, no-store" } },
    );
  await env.DB.prepare(
    "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'report.export','report',?5,'success',?6)",
  )
    .bind(
      crypto.randomUUID(),
      auth.organizationId,
      campusId || null,
      auth.userId,
      key,
      safeMetadata({ format, from, to, rows: data.rows.length }),
    )
    .run();
  if (format === "csv") {
    const lines = [
      data.columns.map((c) => csv(c.label)).join(","),
      ...data.rows.map((row) =>
        data.columns.map((c) => csv(row[c.key])).join(","),
      ),
    ];
    return new Response("\ufeff" + lines.join("\r\n"), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${key.replaceAll(".", "-")}-${from}-to-${to}.csv"`,
        "cache-control": "private, no-store",
      },
    });
  }
  if (format !== "print")
    return Response.json(
      { error: "Choose JSON, CSV or print format." },
      { status: 400 },
    );
  const identity=await loadReportIdentity(env.DB,auth.organizationId,campusId);
  const rows=data.rows.map(row=>Object.fromEntries(data.columns.map(col=>[col.key,col.type==="money"?reportMoney(row[col.key],identity.currency):row[col.key]])));
  const values:Array<[string,string]>=[["Records",String(rows.length)]];
  if(!report.snapshot)values.push(["From",from],["To",to]);
  const official=["Academics","Assessment","Attendance","Admissions","Timetable"].includes(report.category);
  const html=registerReport(request,identity,report.title,data.columns.map(c=>[c.key,c.label]),rows,values,official);
  return new Response(html,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"private, no-store","x-frame-options":"DENY"}});
}
