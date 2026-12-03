import {currentOfficialFiles} from "../lib/official-document-files";
import {dashboardCampusId} from "../lib/dashboard-campus";
import { loadStudentPersonalProfile } from "../lib/student-personal-profile";
import { env } from "cloudflare:workers";
import { redirect } from "next/navigation";
import { getApplicationIdentity } from "../lib/managed-auth";
import DashboardShell from "./DashboardShell";
import {isDashboardTheme} from "../lib/dashboard-theme";
import PublicLandingPage from "./PublicLandingPage";
import SchoolSelectionPanel from "./SchoolSelectionPanel";
import type { AccessData } from "./AccessControlPanel";
import type { ConfigurationData } from "./ConfigurationPanel";
import type { SecurityData } from "./SecurityPanel";
import type { StudentDirectoryData } from "./StudentDirectoryPanel";
import type { AdmissionsData } from "./AdmissionsPanel";
import type { StaffDirectoryData } from "./StaffDirectoryPanel";
import type { TeachersData } from "./TeachersPanel";
import type { StaffAttendanceData } from "./StaffAttendancePanel";
import type { PayrollData } from "./PayrollPanel";
import type { AcademicsData } from "./AcademicsPanel";
import type { PublicContentData } from "./PublicContentPanel";
import {
  acceptPendingInvitation,
  authorize,
  getOrganizationChoices,
  ensureAdmissionAccess,
  ensureConfigurationAccess,
  ensureDefaultRoles,
  ensureSecurityAccess,
  ensureStaffAccess,
  ensureStudentAccess,
  ensureTimetableAccess,
  ensureExaminationScheduleAccess,
  ensureLearningAccess,
  ensureCommunicationAccess,
  ensurePortalAccess,
  ensureOperationsAccess,
  ensureAnalyticsAccess,
  ensureReportsAccess,
  ensureTemplatesAccess,
  ensureFeeAccess,
} from "../lib/authorization";
import { organizationAllowsDashboard } from "../lib/subscriptions";

export const dynamic = "force-dynamic";

type PublicLandingData = {
  teamMembers: Array<{
    id: string;
    name: string;
    public_role: string;
    biography: string;
    group_name: string;
    campus_name: string | null;
    image_path: string | null;
    photo_asset_id: string | null;
    display_order: number;
  }>;
  downloads: Array<{
    id: string;
    title: string;
    description: string | null;
    original_name: string;
    category: string;
    content_type: string;
    size_bytes: number;
    campus_name: string | null;
    published_at: number | null;
  }>;
  newsEvents: Array<{
    id: string;
    kind: string;
    title: string;
    summary: string;
    event_starts_at: number | null;
    location: string | null;
    campus_name: string | null;
    published_at: number | null;
  }>;
};

async function loadPublicLandingData(): Promise<PublicLandingData> {
  const organization = await env.DB.prepare(
    "SELECT id FROM organizations WHERE status='active' ORDER BY created_at LIMIT 1",
  ).first<{ id: string }>();
  if (!organization) return { downloads: [], newsEvents: [], teamMembers: [] };
  const [downloads, newsEvents, teamMembers] = await Promise.all([
    env.DB.prepare(
      "SELECT d.id,d.title,d.description,d.category,a.content_type,d.published_at,a.original_name,a.size_bytes,c.name campus_name FROM public_downloads d JOIN storage_assets a ON a.id=d.asset_id LEFT JOIN campuses c ON c.id=d.campus_id WHERE d.organization_id=?1 AND d.status='published' ORDER BY d.published_at DESC LIMIT 200",
    )
      .bind(organization.id)
      .all<PublicLandingData["downloads"][number]>(),
    env.DB.prepare(
      "SELECT n.id,n.kind,n.title,n.summary,n.event_starts_at,n.location,n.published_at,c.name campus_name FROM public_news_events n LEFT JOIN campuses c ON c.id=n.campus_id WHERE n.organization_id=?1 AND n.status='published' ORDER BY CASE WHEN n.kind='event' AND n.event_starts_at>=?2 THEN 0 ELSE 1 END,COALESCE(n.event_starts_at,n.published_at) DESC LIMIT 200",
    )
      .bind(organization.id, Date.now())
      .all<PublicLandingData["newsEvents"][number]>(),
    env.DB.prepare(
      "SELECT p.id,s.first_name||' '||coalesce(s.last_name,'') name,p.public_role,p.biography,p.group_name,c.name campus_name,p.image_path,s.photo_asset_id,p.display_order FROM public_team_members p JOIN staff s ON s.id=p.staff_id LEFT JOIN campuses c ON c.id=s.campus_id WHERE p.organization_id=?1 AND p.status='published' AND s.status='active' ORDER BY CASE p.group_name WHEN 'Management Team' THEN 1 WHEN 'Administration Team' THEN 2 WHEN 'Teaching Team' THEN 3 ELSE 4 END,p.display_order,name",
    )
      .bind(organization.id)
      .all<PublicLandingData["teamMembers"][number]>(),
  ]);
  return {
    downloads: downloads.results,
    newsEvents: newsEvents.results,
    teamMembers: teamMembers.results,
  };
}

async function loadPublicContentData(
  organizationId: string,
): Promise<PublicContentData> {
  const [campuses, downloads, newsEvents, teamMembers, staff] =
    await Promise.all([
      env.DB.prepare(
        "SELECT id,name FROM campuses WHERE organization_id=?1 AND status='active' ORDER BY is_main DESC,name",
      )
        .bind(organizationId)
        .all<PublicContentData["campuses"][number]>(),
      env.DB.prepare(
        "SELECT d.id,d.title,d.description,d.category,a.content_type,d.status,a.original_name,a.size_bytes,c.name campus_name FROM public_downloads d JOIN storage_assets a ON a.id=d.asset_id LEFT JOIN campuses c ON c.id=d.campus_id WHERE d.organization_id=?1 ORDER BY d.published_at DESC,d.created_at DESC",
      )
        .bind(organizationId)
        .all<PublicContentData["downloads"][number]>(),
      env.DB.prepare(
        "SELECT n.id,n.campus_id,n.kind,n.title,n.summary,n.event_starts_at,n.location,n.status,c.name campus_name FROM public_news_events n LEFT JOIN campuses c ON c.id=n.campus_id WHERE n.organization_id=?1 ORDER BY COALESCE(n.event_starts_at,n.published_at) DESC",
      )
        .bind(organizationId)
        .all<PublicContentData["newsEvents"][number]>(),
      env.DB.prepare(
        "SELECT p.*,s.first_name||' '||coalesce(s.last_name,'') staff_name,s.designation staff_designation,s.photo_asset_id,c.name campus_name FROM public_team_members p JOIN staff s ON s.id=p.staff_id LEFT JOIN campuses c ON c.id=s.campus_id WHERE p.organization_id=?1 ORDER BY CASE p.group_name WHEN 'Management Team' THEN 1 WHEN 'Administration Team' THEN 2 WHEN 'Teaching Team' THEN 3 ELSE 4 END,p.display_order,staff_name",
      )
        .bind(organizationId)
        .all<PublicContentData["teamMembers"][number]>(),
      env.DB.prepare(
        "SELECT s.id,s.first_name||' '||coalesce(s.last_name,'') name,s.designation,s.photo_asset_id,c.name campus_name FROM staff s JOIN campuses c ON c.id=s.campus_id WHERE s.organization_id=?1 AND s.status='active' ORDER BY c.is_main DESC,c.name,s.first_name,s.last_name",
      )
        .bind(organizationId)
        .all<PublicContentData["staff"][number]>(),
    ]);
  return {
    campuses: campuses.results,
    downloads: downloads.results,
    newsEvents: newsEvents.results,
    teamMembers: teamMembers.results,
    staff: staff.results,
    canManage: true,
  };
}

async function loadAccessData(organizationId: string, schoolAccountEditor: boolean, campusId: string | null): Promise<AccessData> {
  const [
    users,
    roles,
    permissions,
    campuses,
    students,
    guardians,
    staff,
    school,
  ] = await Promise.all([
    env.DB.prepare(
      `SELECT u.id,u.display_name name,CASE WHEN u.email LIKE '%@managed.haza-sms.invalid' THEN '' ELSE u.email END email,om.status,
        r.name roles,r.key role_key,om.id membership_id,mr.role_id,mr.campus_id,c.name campus_name,
        ma.id managed_account_id,ma.username,ma.account_type,ma.must_change_password,
        EXISTS(SELECT 1 FROM audit_logs a WHERE a.organization_id=om.organization_id AND a.entity_id=ma.id AND a.action IN ('account.bulk_create','account.bulk_first_password')) random_starter,

        COALESCE(s.admission_number,st.employee_number,f.family_code,g.primary_phone,'') linked_record,
        COALESCE(trim(s.first_name||' '||coalesce(s.last_name,'')),trim(st.first_name||' '||coalesce(st.last_name,'')),trim(g.first_name||' '||coalesce(g.last_name,'')),'') linked_name,
        st.staff_category,
        (SELECT group_concat(DISTINCT sg.relationship) FROM student_guardians sg WHERE sg.guardian_id=ma.guardian_id AND (?2 IS NULL OR EXISTS(SELECT 1 FROM enrollments e WHERE e.organization_id=om.organization_id AND e.student_id=sg.student_id AND e.status='active' AND e.campus_id=?2))) relationship,
        (SELECT group_concat(trim(rs.first_name||' '||coalesce(rs.last_name,'')), ' · ') FROM student_guardians sg JOIN students rs ON rs.id=sg.student_id WHERE sg.guardian_id=ma.guardian_id AND rs.organization_id=om.organization_id AND rs.enrollment_status='active' AND EXISTS(SELECT 1 FROM enrollments e WHERE e.organization_id=rs.organization_id AND e.student_id=rs.id AND (?2 IS NULL OR e.campus_id=?2) AND e.status='active')) related_students
      FROM organization_memberships om
      JOIN users u ON u.id=om.user_id
      LEFT JOIN membership_roles mr ON mr.membership_id=om.id AND mr.rowid=(SELECT ar.rowid FROM membership_roles ar WHERE ar.membership_id=om.id ORDER BY CASE WHEN ar.campus_id=?2 THEN 0 WHEN ar.campus_id IS NULL THEN 1 ELSE 2 END,ar.assigned_at DESC,ar.rowid LIMIT 1)
      LEFT JOIN roles r ON r.id=mr.role_id
      LEFT JOIN campuses c ON c.id=mr.campus_id
      LEFT JOIN managed_accounts ma ON ma.user_id=u.id AND ma.organization_id=om.organization_id
      LEFT JOIN students s ON s.id=ma.student_id
      LEFT JOIN guardians g ON g.id=ma.guardian_id
      LEFT JOIN families f ON f.id=g.family_id
      LEFT JOIN staff st ON st.id=ma.staff_id
      WHERE om.organization_id=?1 AND (?2 IS NULL OR
        s.home_campus_id=?2 OR st.campus_id=?2 OR
        EXISTS(SELECT 1 FROM student_guardians sg JOIN students gs ON gs.id=sg.student_id AND gs.organization_id=om.organization_id
               JOIN enrollments e ON e.student_id=gs.id AND e.organization_id=om.organization_id
               WHERE sg.guardian_id=ma.guardian_id AND gs.enrollment_status='active' AND e.status='active' AND e.campus_id=?2) OR
        (ma.id IS NULL AND (EXISTS(SELECT 1 FROM membership_roles ar WHERE ar.membership_id=om.id AND ar.campus_id=?2)
          OR EXISTS(SELECT 1 FROM campus_memberships cm WHERE cm.membership_id=om.id AND cm.campus_id=?2))))
      ORDER BY u.display_name`,
    )
      .bind(organizationId, campusId)
      .all<AccessData["users"][number]>(),
    env.DB.prepare(
      `SELECT r.id,r.key,r.name,r.scope,r.is_system,count(rp.permission_id) permission_count,group_concat(p.code, ',') permission_codes FROM roles r LEFT JOIN role_permissions rp ON rp.role_id=r.id LEFT JOIN permissions p ON p.id=rp.permission_id WHERE r.organization_id=?1 GROUP BY r.id,r.key,r.name,r.scope,r.is_system ORDER BY r.is_system DESC,r.name`,
    )
      .bind(organizationId)
      .all<AccessData["roles"][number]>(),
    env.DB.prepare(
      "SELECT code,module,action,sensitive FROM permissions ORDER BY module,action",
    ).all<AccessData["permissions"][number]>(),
    env.DB.prepare(
      "SELECT id,name,code FROM campuses WHERE organization_id=?1 AND (?2 IS NULL OR id=?2) AND status='active' ORDER BY is_main DESC,name",
    )
      .bind(organizationId, campusId)
      .all<AccessData["campuses"][number]>(),
    env.DB.prepare(
      "SELECT s.id,trim(s.first_name||' '||coalesce(s.last_name,'')) name,s.admission_number reference,'student' kind,'' detail FROM students s LEFT JOIN managed_accounts ma ON ma.student_id=s.id AND ma.organization_id=s.organization_id WHERE s.organization_id=?1 AND (?2 IS NULL OR s.home_campus_id=?2) AND s.enrollment_status='active' AND ma.id IS NULL ORDER BY s.first_name,s.last_name",
    )
      .bind(organizationId, campusId)
      .all<AccessData["students"][number]>(),
    env.DB.prepare(
      "SELECT g.id,trim(g.first_name||' '||coalesce(g.last_name,'')) name,coalesce(f.family_code,g.primary_phone) reference,'parent' kind,(SELECT group_concat(trim(s.first_name||' '||coalesce(s.last_name,'')), ' · ') FROM student_guardians sg JOIN students s ON s.id=sg.student_id WHERE sg.guardian_id=g.id AND s.organization_id=g.organization_id AND s.enrollment_status='active' AND EXISTS(SELECT 1 FROM enrollments e WHERE e.organization_id=s.organization_id AND e.student_id=s.id AND (?2 IS NULL OR e.campus_id=?2) AND e.status='active')) detail FROM guardians g LEFT JOIN families f ON f.id=g.family_id LEFT JOIN managed_accounts ma ON ma.guardian_id=g.id AND ma.organization_id=g.organization_id WHERE g.organization_id=?1 AND (?2 IS NULL OR EXISTS(SELECT 1 FROM student_guardians sg JOIN students gs ON gs.id=sg.student_id AND gs.organization_id=g.organization_id JOIN enrollments e ON e.student_id=gs.id AND e.organization_id=g.organization_id WHERE sg.guardian_id=g.id AND gs.enrollment_status='active' AND e.status='active' AND e.campus_id=?2)) AND g.status='active' AND ma.id IS NULL ORDER BY g.first_name,g.last_name",
    )
      .bind(organizationId, campusId)
      .all<AccessData["guardians"][number]>(),
    env.DB.prepare(
      "SELECT s.id,trim(s.first_name||' '||coalesce(s.last_name,'')) name,s.employee_number reference,s.staff_category kind,s.designation detail FROM staff s LEFT JOIN managed_accounts ma ON ma.staff_id=s.id AND ma.organization_id=s.organization_id WHERE s.organization_id=?1 AND (?2 IS NULL OR s.campus_id=?2) AND s.status='active' AND ma.id IS NULL ORDER BY s.first_name,s.last_name",
    )
      .bind(organizationId, campusId)
      .all<AccessData["staff"][number]>(),
    env.DB.prepare(
      "SELECT COALESCE(abbreviation,slug) school_code FROM organizations WHERE id=?1",
    )
      .bind(organizationId)
      .first<{ school_code: string }>(),
  ]);
  return {
    canNumberFamilies: schoolAccountEditor,
    canIssueFirstPasswords: schoolAccountEditor,
    users: users.results,
    roles: roles.results,
    permissions: permissions.results,
    campuses: campuses.results,
    students: students.results,
    guardians: guardians.results,
    staff: staff.results,
    schoolCode: school?.school_code || "",
  };
}

async function loadConfigurationData(
  organizationId: string,
  canEditSchoolFiles: boolean,
): Promise<ConfigurationData> {
  const [school, campuses, academicYears, assets] = await Promise.all([
    env.DB.prepare(
      `SELECT o.id,o.name,o.abbreviation,o.institution_type,s.tagline,s.address,s.email,s.phone,s.website,s.timezone,s.currency,s.date_input_format,s.date_display_format,s.student_number_pattern,s.student_number_digits,s.student_number_next,s.institution_details_json FROM organizations o JOIN organization_settings s ON s.organization_id=o.id WHERE o.id=?1`,
    )
      .bind(organizationId)
      .first<ConfigurationData["school"]>(),
    env.DB.prepare(
      `SELECT c.id,c.name,c.code,c.abbreviation,c.is_main,c.status,s.use_school_address,s.address,s.use_school_bank_details,s.bank_name,s.use_school_logo1,s.use_school_logo2,s.use_school_report_header,s.use_school_principal_signature,s.institution_details_json,s.student_number_pattern FROM campuses c JOIN campus_settings s ON s.campus_id=c.id WHERE c.organization_id=?1 ORDER BY c.is_main DESC,c.name`,
    )
      .bind(organizationId)
      .all<ConfigurationData["campuses"][number]>(),
    env.DB.prepare(
      "SELECT id,name,starts_on,ends_on,is_current,status FROM academic_years WHERE organization_id=?1 ORDER BY starts_on DESC",
    )
      .bind(organizationId)
      .all<ConfigurationData["academicYears"][number]>(),
    currentOfficialFiles(env.DB,organizationId,true),
  ]);
  if (!school) throw new Error("School configuration is missing.");
  return {
    school,
    campuses: campuses.results,
    academicYears: academicYears.results,
    assets,
    canEditSchoolFiles,
  };
}

async function loadSecurityData(organizationId: string): Promise<SecurityData> {
  const since = Date.now() - 86400000;
  const [logs, campuses, backups, events, failed, sensitive, lastBackup] =
    await Promise.all([
      env.DB.prepare(
        `SELECT a.id,a.action,a.entity_type,a.entity_id,a.outcome,a.created_at,u.display_name actor_name,c.name campus_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_user_id LEFT JOIN campuses c ON c.id=a.campus_id WHERE a.organization_id=?1 ORDER BY a.created_at DESC LIMIT 100`,
      )
        .bind(organizationId)
        .all<SecurityData["logs"][number]>(),
      env.DB.prepare(
        "SELECT id,name FROM campuses WHERE organization_id=?1 ORDER BY is_main DESC,name",
      )
        .bind(organizationId)
        .all<SecurityData["campuses"][number]>(),
      env.DB.prepare(
        `SELECT b.id,b.status,b.size_bytes,b.created_at,b.completed_at,u.display_name actor_name FROM backup_runs b LEFT JOIN users u ON u.id=b.requested_by WHERE b.organization_id=?1 ORDER BY b.created_at DESC LIMIT 25`,
      )
        .bind(organizationId)
        .all<SecurityData["backups"][number]>(),
      env.DB.prepare(
        "SELECT count(*) value FROM audit_logs WHERE organization_id=?1 AND created_at>=?2",
      )
        .bind(organizationId, since)
        .first<{ value: number }>(),
      env.DB.prepare(
        "SELECT count(*) value FROM audit_logs WHERE organization_id=?1 AND created_at>=?2 AND outcome!='success'",
      )
        .bind(organizationId, since)
        .first<{ value: number }>(),
      env.DB.prepare(
        "SELECT count(*) value FROM audit_logs WHERE organization_id=?1 AND created_at>=?2 AND (action LIKE '%permission%' OR action LIKE '%role%' OR action LIKE '%backup%' OR action LIKE '%asset%')",
      )
        .bind(organizationId, since)
        .first<{ value: number }>(),
      env.DB.prepare(
        "SELECT max(completed_at) value FROM backup_runs WHERE organization_id=?1 AND status='completed'",
      )
        .bind(organizationId)
        .first<{ value: number | null }>(),
    ]);
  return {
    logs: logs.results,
    campuses: campuses.results,
    backups: backups.results,
    summary: {
      events24h: events?.value ?? 0,
      failed24h: failed?.value ?? 0,
      sensitive24h: sensitive?.value ?? 0,
      lastBackupAt: lastBackup?.value ?? null,
    },
  };
}

async function loadStudentDirectoryData(
  organizationId: string,
  campusId: string | null,
  accessibleCampuses: StudentDirectoryData["campuses"],
  organizationWide: boolean,
  canPlaceStudents: boolean,
): Promise<StudentDirectoryData> {
  const directoryCampusId = campusId ?? (organizationWide ? null : "__no_dashboard_campus__");
  const placementCampuses = canPlaceStudents || directoryCampusId === null ? accessibleCampuses.map(c => c.id) : [directoryCampusId];
  const [
    students,
    classes,
    sections,
    academicYears,
    campusSummary,
    total,
    active,
    applicants,
    archived,
  ] = await Promise.all([
    env.DB.prepare(
      `SELECT s.id,s.admission_number,s.first_name,s.last_name,s.preferred_name,s.gender,s.date_of_birth,s.enrollment_status,s.admitted_on,s.photo_asset_id,c.name campus_name,g.name grade_level_name,cl.name class_name,se.name section_name FROM students s JOIN campuses c ON c.id=s.home_campus_id LEFT JOIN enrollments e ON e.student_id=s.id AND e.status='active' AND e.academic_year_id=(SELECT id FROM academic_years WHERE organization_id=?1 AND is_current=1 LIMIT 1) LEFT JOIN classes cl ON cl.id=e.class_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id LEFT JOIN sections se ON se.id=e.section_id WHERE s.organization_id=?1 AND s.enrollment_status<>'archived' AND (?2 IS NULL OR s.home_campus_id=?2) ORDER BY s.admission_number COLLATE NOCASE,s.first_name,s.last_name LIMIT 25`,
    )
      .bind(organizationId, directoryCampusId)
      .all<StudentDirectoryData["students"][number]>(),
    env.DB.prepare(
      "SELECT cl.id,cl.name,cl.campus_id,g.name grade_level_name FROM classes cl LEFT JOIN grade_levels g ON g.id=cl.grade_level_id WHERE cl.organization_id=?1 AND cl.status='active' AND (cl.campus_id IS NULL OR cl.campus_id IN (SELECT value FROM json_each(?2))) ORDER BY g.sort_order,cl.sort_order,cl.name",
    )
      .bind(organizationId, JSON.stringify(placementCampuses))
      .all<StudentDirectoryData["classes"][number]>(),
    env.DB.prepare(
      "SELECT se.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name||' — '||se.name ELSE g.name||' — '||cl.name||' — '||se.name END name,se.campus_id,se.class_id FROM sections se JOIN classes cl ON cl.id=se.class_id AND cl.organization_id=se.organization_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id WHERE se.organization_id=?1 AND se.status='active' AND se.campus_id IN (SELECT value FROM json_each(?2)) ORDER BY g.sort_order,cl.sort_order,se.name",
    )
      .bind(organizationId, JSON.stringify(placementCampuses))
      .all<StudentDirectoryData["sections"][number]>(),
    env.DB.prepare(
      "SELECT id,name,is_current,status FROM academic_years WHERE organization_id=?1 ORDER BY starts_on DESC",
    )
      .bind(organizationId)
      .all<StudentDirectoryData["academicYears"][number]>(),
    env.DB.prepare(
      `SELECT c.id campus_id,c.name,count(s.id) total,sum(CASE WHEN s.enrollment_status='active' THEN 1 ELSE 0 END) active,sum(CASE WHEN s.enrollment_status='applicant' THEN 1 ELSE 0 END) applicants,sum(CASE WHEN s.enrollment_status='archived' THEN 1 ELSE 0 END) archived FROM campuses c LEFT JOIN students s ON s.home_campus_id=c.id AND s.organization_id=c.organization_id WHERE c.organization_id=?1 AND c.status='active' AND (?2 IS NULL OR c.id=?2) GROUP BY c.id,c.name,c.is_main ORDER BY c.is_main DESC,c.name`,
    )
      .bind(organizationId, directoryCampusId)
      .all<NonNullable<StudentDirectoryData["campusSummary"]>[number]>(),
    env.DB.prepare(
      "SELECT count(*) value FROM students WHERE organization_id=?1 AND (?2 IS NULL OR home_campus_id=?2)",
    )
      .bind(organizationId, directoryCampusId)
      .first<{ value: number }>(),
    env.DB.prepare(
      "SELECT count(*) value FROM students WHERE organization_id=?1 AND enrollment_status='active' AND (?2 IS NULL OR home_campus_id=?2)",
    )
      .bind(organizationId, directoryCampusId)
      .first<{ value: number }>(),
    env.DB.prepare(
      "SELECT count(*) value FROM students WHERE organization_id=?1 AND enrollment_status='applicant' AND (?2 IS NULL OR home_campus_id=?2)",
    )
      .bind(organizationId, directoryCampusId)
      .first<{ value: number }>(),
    env.DB.prepare(
      "SELECT count(*) value FROM students WHERE organization_id=?1 AND enrollment_status='archived' AND (?2 IS NULL OR home_campus_id=?2)",
    )
      .bind(organizationId, directoryCampusId)
      .first<{ value: number }>(),
  ]);
  return {
    students: students.results,
    campuses: accessibleCampuses,
    campusSummary: campusSummary.results,
    classes: classes.results.filter(c => directoryCampusId === null || !c.campus_id || c.campus_id === directoryCampusId),
    sections: sections.results.filter(s => directoryCampusId === null || s.campus_id === directoryCampusId),
    transferPlacement: canPlaceStudents && directoryCampusId ? {classes:classes.results,sections:sections.results} : undefined,
    academicYears: academicYears.results,
    summary: {
      total: total?.value ?? 0,
      active: active?.value ?? 0,
      applicants: applicants?.value ?? 0,
      archived: archived?.value ?? 0,
    },
    page: 1,
    pageSize: 25,
    activeCampusId: campusId,
    organizationWide,
  };
}

async function loadAdmissionsData(
  organizationId: string,
  campusId: string | null,
): Promise<AdmissionsData> {
  const [enquiries, applications, campuses, classes, academicYears, summary] =
    await Promise.all([
      env.DB.prepare(
        `SELECT e.id,e.enquiry_number,e.child_first_name,e.child_last_name,e.guardian_name,e.primary_phone,e.source,e.status,e.priority,e.next_follow_up_on,e.created_at,c.name campus_name,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name ELSE g.name||' — '||cl.name END class_name FROM admission_enquiries e JOIN campuses c ON c.id=e.campus_id LEFT JOIN classes cl ON cl.id=e.applying_class_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=e.organization_id WHERE e.organization_id=?1 AND (?2 IS NULL OR e.campus_id=?2) ORDER BY e.created_at DESC LIMIT 100`,
      )
        .bind(organizationId, campusId)
        .all<AdmissionsData["enquiries"][number]>(),
      env.DB.prepare(
        `SELECT a.id,a.application_number,a.enquiry_id,a.child_first_name,a.child_last_name,a.guardian_name,a.primary_phone,a.status,a.submitted_on,a.created_at,c.name campus_name,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name ELSE g.name||' — '||cl.name END class_name FROM admission_applications a JOIN campuses c ON c.id=a.campus_id LEFT JOIN classes cl ON cl.id=a.applying_class_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=a.organization_id WHERE a.organization_id=?1 AND (?2 IS NULL OR a.campus_id=?2) ORDER BY a.created_at DESC LIMIT 50`,
      )
        .bind(organizationId, campusId)
        .all<AdmissionsData["applications"][number]>(),
      env.DB.prepare(
        "SELECT id,name FROM campuses WHERE organization_id=?1 AND status='active' AND (?2 IS NULL OR id=?2) ORDER BY is_main DESC,name",
      )
        .bind(organizationId, campusId)
        .all<AdmissionsData["campuses"][number]>(),
      env.DB.prepare(
        "SELECT cl.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name ELSE g.name||' — '||cl.name END name,cl.campus_id FROM classes cl LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id WHERE cl.organization_id=?1 AND cl.status='active' AND (?2 IS NULL OR cl.campus_id IS NULL OR cl.campus_id=?2) ORDER BY g.sort_order,cl.sort_order,cl.name",
      )
        .bind(organizationId, campusId)
        .all<AdmissionsData["classes"][number]>(),
      env.DB.prepare(
        "SELECT id,name,is_current FROM academic_years WHERE organization_id=?1 ORDER BY starts_on DESC",
      )
        .bind(organizationId)
        .all<AdmissionsData["academicYears"][number]>(),
      env.DB.prepare(
        `SELECT count(*) total,sum(CASE WHEN status='new' THEN 1 ELSE 0 END) new_count,sum(CASE WHEN status='contacted' THEN 1 ELSE 0 END) contacted_count,sum(CASE WHEN status='application_started' THEN 1 ELSE 0 END) converted_count,sum(CASE WHEN next_follow_up_on IS NOT NULL AND next_follow_up_on<=date('now') AND status NOT IN ('closed','application_started') THEN 1 ELSE 0 END) followups_due FROM admission_enquiries WHERE organization_id=?1 AND (?2 IS NULL OR campus_id=?2)`,
      )
        .bind(organizationId, campusId)
        .first<AdmissionsData["summary"]>(),
    ]);
  return {
    enquiries: enquiries.results,
    applications: applications.results,
    campuses: campuses.results,
    classes: classes.results,
    academicYears: academicYears.results,
    summary: summary ?? {
      total: 0,
      new_count: 0,
      contacted_count: 0,
      converted_count: 0,
      followups_due: 0,
    },
  };
}

async function loadStaffDirectoryData(
  organizationId: string,
  canViewFinancial: boolean,
  campusId: string | null,
): Promise<StaffDirectoryData> {
  const [staff, campuses, total, active, teaching, nonTeaching] =
    await Promise.all([
      env.DB.prepare(
        `SELECT s.id,s.campus_id,s.employee_number,s.first_name,s.last_name,s.preferred_name,s.phone,s.email,s.designation,s.department,s.staff_category,s.employment_type,s.joined_on,s.status,s.photo_asset_id,c.name campus_name FROM staff s JOIN campuses c ON c.id=s.campus_id WHERE s.organization_id=?1 AND (?2 IS NULL OR s.campus_id=?2) ORDER BY CASE s.status WHEN 'active' THEN 0 ELSE 1 END,s.first_name,s.last_name LIMIT 150`,
      )
        .bind(organizationId, campusId)
        .all<StaffDirectoryData["staff"][number]>(),
      env.DB.prepare(
        "SELECT id,name,code FROM campuses WHERE organization_id=?1 AND status='active' AND (?2 IS NULL OR id=?2) ORDER BY is_main DESC,name",
      )
        .bind(organizationId, campusId)
        .all<StaffDirectoryData["campuses"][number]>(),
      env.DB.prepare(
        "SELECT count(*) value FROM staff WHERE organization_id=?1 AND (?2 IS NULL OR campus_id=?2)",
      )
        .bind(organizationId, campusId)
        .first<{ value: number }>(),
      env.DB.prepare(
        "SELECT count(*) value FROM staff WHERE organization_id=?1 AND status='active' AND (?2 IS NULL OR campus_id=?2)",
      )
        .bind(organizationId, campusId)
        .first<{ value: number }>(),
      env.DB.prepare(
        "SELECT count(*) value FROM staff WHERE organization_id=?1 AND status='active' AND staff_category='teaching' AND (?2 IS NULL OR campus_id=?2)",
      )
        .bind(organizationId, campusId)
        .first<{ value: number }>(),
      env.DB.prepare(
        "SELECT count(*) value FROM staff WHERE organization_id=?1 AND status='active' AND staff_category='non_teaching' AND (?2 IS NULL OR campus_id=?2)",
      )
        .bind(organizationId, campusId)
        .first<{ value: number }>(),
    ]);
  return {
    staff: staff.results,
    activeCampusId: campusId,
    campuses: campuses.results,
    summary: {
      total: total?.value ?? 0,
      active: active?.value ?? 0,
      teaching: teaching?.value ?? 0,
      nonTeaching: nonTeaching?.value ?? 0,
    },
    canViewFinancial,
  };
}

async function loadTeachersData(organizationId: string, campusId: string | null): Promise<TeachersData> {
  const [
    assignments,
    classTeachers,
    teachers,
    subjects,
    classes,
    sections,
    years,
    campuses,
    curriculumCoverage,
  ] = await Promise.all([
    env.DB.prepare(
      `SELECT a.id,a.staff_id,a.weekly_periods,a.is_primary,s.employee_number,s.first_name,s.last_name,s.designation,sub.name subject_name,sub.code subject_code,sub.color,cl.name class_name,se.name section_name,c.name campus_name,y.name academic_year_name FROM teacher_subject_assignments a JOIN staff s ON s.id=a.staff_id JOIN subjects sub ON sub.id=a.subject_id JOIN classes cl ON cl.id=a.class_id LEFT JOIN sections se ON se.id=a.section_id JOIN campuses c ON c.id=a.campus_id JOIN academic_years y ON y.id=a.academic_year_id WHERE a.organization_id=?1 AND a.status='active' AND (?2 IS NULL OR a.campus_id=?2) ORDER BY s.first_name,cl.sort_order,sub.name`,
    )
      .bind(organizationId, campusId)
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT a.id,a.staff_id,s.employee_number,s.first_name,s.last_name,cl.name class_name,se.name section_name,c.name campus_name,y.name academic_year_name,a.notes FROM class_teacher_assignments a JOIN staff s ON s.id=a.staff_id JOIN classes cl ON cl.id=a.class_id LEFT JOIN sections se ON se.id=a.section_id JOIN campuses c ON c.id=a.campus_id JOIN academic_years y ON y.id=a.academic_year_id WHERE a.organization_id=?1 AND a.status='active' AND (?2 IS NULL OR a.campus_id=?2) ORDER BY c.name,cl.sort_order,se.name`,
    )
      .bind(organizationId, campusId)
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT id,employee_number,first_name,last_name,campus_id,designation FROM staff WHERE organization_id=?1 AND status='active' AND staff_category IN ('teaching','management') AND (?2 IS NULL OR campus_id=?2) ORDER BY first_name,last_name",
    )
      .bind(organizationId, campusId)
      .all<TeachersData["teachers"][number]>(),
    env.DB.prepare(
      "SELECT id,name,code,campus_id,color,subject_type FROM subjects WHERE organization_id=?1 AND status='active' AND (?2 IS NULL OR campus_id IS NULL OR campus_id=?2) ORDER BY name",
    )
      .bind(organizationId, campusId)
      .all<TeachersData["subjects"][number]>(),
    env.DB.prepare(
      "SELECT cl.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name ELSE g.name||' — '||cl.name END name,cl.code,cl.campus_id FROM classes cl LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id WHERE cl.organization_id=?1 AND cl.status='active' AND (?2 IS NULL OR cl.campus_id IS NULL OR cl.campus_id=?2) ORDER BY g.sort_order,cl.sort_order,cl.name",
    )
      .bind(organizationId, campusId)
      .all<TeachersData["classes"][number]>(),
    env.DB.prepare(
      "SELECT se.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name||' — '||se.name ELSE g.name||' — '||cl.name||' — '||se.name END name,se.class_id,se.campus_id FROM sections se JOIN classes cl ON cl.id=se.class_id AND cl.organization_id=se.organization_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id WHERE se.organization_id=?1 AND se.status='active' AND (?2 IS NULL OR se.campus_id=?2) ORDER BY g.sort_order,cl.sort_order,se.name",
    )
      .bind(organizationId, campusId)
      .all<TeachersData["sections"][number]>(),
    env.DB.prepare(
      "SELECT id,name,is_current FROM academic_years WHERE organization_id=?1 AND status!='archived' ORDER BY starts_on DESC",
    )
      .bind(organizationId)
      .all<TeachersData["academicYears"][number]>(),
    env.DB.prepare(
      "SELECT id,name FROM campuses WHERE organization_id=?1 AND status='active' AND (?2 IS NULL OR id=?2) ORDER BY is_main DESC,name",
    )
      .bind(organizationId, campusId)
      .all<TeachersData["campuses"][number]>(),
    env.DB.prepare(
      `SELECT m.id,m.weekly_periods,m.is_compulsory,g.name grade_name,cl.name class_name,s.name subject_name,s.code subject_code,c.name campus_name,y.name academic_year_name,(SELECT count(*) FROM teacher_subject_assignments a WHERE a.organization_id=m.organization_id AND a.academic_year_id=m.academic_year_id AND a.subject_id=m.subject_id AND (m.class_id IS NULL OR a.class_id=m.class_id) AND (m.campus_id IS NULL OR a.campus_id=m.campus_id)  AND (?2 IS NULL OR a.campus_id=?2) AND a.status='active') teacher_count FROM curriculum_mappings m JOIN academic_years y ON y.id=m.academic_year_id JOIN grade_levels g ON g.id=m.grade_level_id LEFT JOIN classes cl ON cl.id=m.class_id JOIN subjects s ON s.id=m.subject_id LEFT JOIN campuses c ON c.id=m.campus_id WHERE m.organization_id=?1 AND m.status='active' AND (?2 IS NULL OR m.campus_id IS NULL OR m.campus_id=?2) ORDER BY g.sort_order,s.name`,
    )
      .bind(organizationId, campusId)
      .all<Record<string, unknown>>(),
  ]);
  const workload = new Map<
    string,
    TeachersData["workload"][number] & { classes: string[]; subjects: string[] }
  >();
  for (const a of assignments.results) {
    const id = String(a.staff_id),
      v = workload.get(id) ?? {
        staff_id: id,
        employee_number: String(a.employee_number),
        name: `${a.first_name} ${a.last_name ?? ""}`.trim(),
        designation: String(a.designation),
        classes: [],
        subjects: [],
        periods: 0,
      };
    const className = `${a.class_name}${a.section_name ? ` · ${a.section_name}` : ""}`;
    if (!v.classes.includes(className)) v.classes.push(className);
    if (!v.subjects.includes(String(a.subject_name)))
      v.subjects.push(String(a.subject_name));
    v.periods += Number(a.weekly_periods);
    workload.set(id, v);
  }
  return {
    activeCampusId: campusId,
    assignments: assignments.results,
    classTeachers: classTeachers.results,
    curriculumCoverage: curriculumCoverage.results,
    workload: [...workload.values()],
    teachers: teachers.results,
    subjects: subjects.results,
    classes: classes.results,
    sections: sections.results,
    academicYears: years.results,
    campuses: campuses.results,
  };
}

async function loadStaffAttendanceData(
  organizationId: string,
  linkedStaffId: string | null,
  campusId: string | null,
): Promise<StaffAttendanceData> {
  const day = new Date().toISOString().slice(0, 10),
    month = day.slice(0, 7),
    selfFilter = " AND (?3 IS NULL OR s.id=?3) AND (?4 IS NULL OR s.campus_id=?4)",
    selfValues = [linkedStaffId, campusId];
  const [roster, summary, monthly, corrections, campuses] = await Promise.all([
    env.DB.prepare(
      `SELECT s.id staff_id,s.employee_number,s.first_name,s.last_name,s.designation,s.department,s.campus_id,c.name campus_name,a.id attendance_id,a.status,a.check_in,a.check_out,a.late_minutes,a.worked_minutes,a.notes FROM staff s JOIN campuses c ON c.id=s.campus_id LEFT JOIN staff_attendance a ON a.staff_id=s.id AND a.organization_id=s.organization_id AND a.attendance_date=?2 WHERE s.organization_id=?1 AND s.status='active'${selfFilter} ORDER BY c.name,s.first_name,s.last_name`,
    )
      .bind(organizationId, day, ...selfValues)
      .all<StaffAttendanceData["roster"][number]>(),
    env.DB.prepare(
      `SELECT count(*) total,sum(CASE WHEN a.status='present' THEN 1 ELSE 0 END) present,sum(CASE WHEN a.status='absent' THEN 1 ELSE 0 END) absent,sum(CASE WHEN a.status='late' THEN 1 ELSE 0 END) late,sum(CASE WHEN a.status='leave' THEN 1 ELSE 0 END) on_leave FROM staff s LEFT JOIN staff_attendance a ON a.staff_id=s.id AND a.organization_id=s.organization_id AND a.attendance_date=?2 WHERE s.organization_id=?1 AND s.status='active'${selfFilter}`,
    )
      .bind(organizationId, day, ...selfValues)
      .first<StaffAttendanceData["summary"]>(),
    env.DB.prepare(
      `SELECT s.id staff_id,s.employee_number,s.first_name,s.last_name,s.designation,count(a.id) marked,sum(CASE WHEN a.status='present' THEN 1 ELSE 0 END) present,sum(CASE WHEN a.status='absent' THEN 1 ELSE 0 END) absent,sum(CASE WHEN a.status='late' THEN 1 ELSE 0 END) late,sum(CASE WHEN a.status='leave' THEN 1 ELSE 0 END) on_leave FROM staff s LEFT JOIN staff_attendance a ON a.staff_id=s.id AND a.organization_id=s.organization_id AND substr(a.attendance_date,1,7)=?2 WHERE s.organization_id=?1 AND s.status='active'${selfFilter} GROUP BY s.id ORDER BY s.first_name`,
    )
      .bind(organizationId, month, ...selfValues)
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT x.*,s.employee_number,s.first_name,s.last_name,a.attendance_date FROM staff_attendance_corrections x JOIN staff s ON s.id=x.staff_id JOIN staff_attendance a ON a.id=x.attendance_id WHERE x.organization_id=?1 AND (?2 IS NULL OR x.staff_id=?2) AND (?3 IS NULL OR s.campus_id=?3) ORDER BY CASE x.status WHEN 'pending' THEN 0 ELSE 1 END,x.created_at DESC LIMIT 50`,
    )
      .bind(organizationId, linkedStaffId, campusId)
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT c.id,c.name FROM campuses c WHERE c.organization_id=?1 AND c.status='active' AND (?2 IS NULL OR EXISTS (SELECT 1 FROM staff s WHERE s.id=?2 AND s.campus_id=c.id)) AND (?3 IS NULL OR c.id=?3) ORDER BY c.is_main DESC,c.name`,
    )
      .bind(organizationId, linkedStaffId, campusId)
      .all<StaffAttendanceData["campuses"][number]>(),
  ]);
  return {
    date: day,
    month,
    campusId: campusId ?? "",
    roster: roster.results,
    summary: summary ?? {
      total: 0,
      present: 0,
      absent: 0,
      late: 0,
      on_leave: 0,
    },
    monthly: monthly.results,
    corrections: corrections.results,
    campuses: campuses.results,
    canManage: true,
    canCorrect: true,
  };
}

async function loadPayrollData(
  organizationId: string,
  permissions: Set<string>,
  campusId: string | null,
): Promise<PayrollData> {
  const [components, assignments, periods, staff, campuses] = await Promise.all(
    [
      env.DB.prepare(
        "SELECT * FROM salary_components WHERE organization_id=?1 AND is_active=1 ORDER BY component_type,name",
      )
        .bind(organizationId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT a.*,s.employee_number,s.first_name,s.last_name,s.designation,c.name campus_name,coalesce(sum(CASE WHEN sc.component_type='earning' THEN x.value ELSE 0 END),0) earnings,coalesce(sum(CASE WHEN sc.component_type='deduction' THEN x.value ELSE 0 END),0) deductions FROM staff_salary_assignments a JOIN staff s ON s.id=a.staff_id JOIN campuses c ON c.id=a.campus_id LEFT JOIN staff_salary_components x ON x.salary_assignment_id=a.id LEFT JOIN salary_components sc ON sc.id=x.component_id WHERE a.organization_id=?1 AND a.status='active' AND (?2 IS NULL OR (a.campus_id=?2 AND s.campus_id=?2)) GROUP BY a.id ORDER BY s.first_name`,
      )
        .bind(organizationId, campusId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT p.*,u.display_name approved_by_name,count(i.id) staff_count,coalesce(sum(i.net_salary),0) net_total FROM payroll_periods p LEFT JOIN users u ON u.id=p.approved_by LEFT JOIN payroll_items i ON i.payroll_period_id=p.id AND i.organization_id=p.organization_id AND (?2 IS NULL OR i.campus_id=?2) WHERE p.organization_id=?1 GROUP BY p.id ORDER BY p.period_month DESC LIMIT 24`,
      )
        .bind(organizationId, campusId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        "SELECT id,employee_number,first_name,last_name,designation,campus_id,base_salary FROM staff WHERE organization_id=?1 AND status='active' AND (?2 IS NULL OR campus_id=?2) ORDER BY first_name,last_name",
      )
        .bind(organizationId, campusId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        "SELECT id,name FROM campuses WHERE organization_id=?1 AND status='active' AND (?2 IS NULL OR id=?2) ORDER BY is_main DESC,name",
      )
        .bind(organizationId, campusId)
        .all<Record<string, unknown>>(),
    ],
  );
  const selectedPeriodId = String(periods.results[0]?.id ?? ""),
    items = selectedPeriodId
      ? await env.DB.prepare(
          `SELECT i.*,s.employee_number,s.first_name,s.last_name,s.designation,c.name campus_name FROM payroll_items i JOIN staff s ON s.id=i.staff_id JOIN campuses c ON c.id=i.campus_id WHERE i.organization_id=?1 AND i.payroll_period_id=?2 AND (?3 IS NULL OR i.campus_id=?3) ORDER BY c.name,s.first_name`,
        )
          .bind(organizationId, selectedPeriodId, campusId)
          .all<Record<string, unknown>>()
      : { results: [] };
  return {
    components: components.results,
    assignments: assignments.results,
    periods: periods.results,
    items: items.results,
    staff: staff.results,
    campuses: campuses.results,
    selectedPeriodId,
    scopedCampusId: campusId,
    canConfigure: permissions.has("payroll.configure"),
    canManageSalaryProfiles: permissions.has("payroll.configure") || permissions.has("payroll.salary_profiles.manage"),
    canGenerate: permissions.has("payroll.generate"),
    canApprove: permissions.has("payroll.approve"),
  };
}

async function loadAcademicsData(
  organizationId: string,
  permissions: Set<string>,
  campusIds: string[],
): Promise<AcademicsData> {
  const campusScope = JSON.stringify(campusIds);
  const [
    academicYears,
    terms,
    grades,
    classes,
    sections,
    campuses,
    subjects,
    curriculumMappings,
  ] = await Promise.all([
    env.DB.prepare(
      "SELECT id,name,starts_on,ends_on,is_current,status FROM academic_years WHERE organization_id=?1 ORDER BY starts_on DESC",
    )
      .bind(organizationId)
      .all<AcademicsData["academicYears"][number]>(),
    env.DB.prepare(
      "SELECT t.*,y.name academic_year_name FROM academic_terms t JOIN academic_years y ON y.id=t.academic_year_id WHERE t.organization_id=?1 ORDER BY y.starts_on DESC,t.sort_order",
    )
      .bind(organizationId)
      .all<AcademicsData["terms"][number]>(),
    env.DB.prepare(
      "SELECT g.*,p.name promotion_to_name FROM grade_levels g LEFT JOIN grade_levels p ON p.id=g.promotion_to_grade_id WHERE g.organization_id=?1 ORDER BY g.sort_order,g.name",
    )
      .bind(organizationId)
      .all<AcademicsData["grades"][number]>(),
    env.DB.prepare(
      "SELECT cl.*,c.name campus_name,y.name academic_year_name,g.name grade_name,(SELECT count(*) FROM sections s WHERE s.class_id=cl.id AND s.organization_id=cl.organization_id AND s.campus_id IN (SELECT value FROM json_each(?2)) AND s.status='active') section_count,(SELECT count(*) FROM enrollments e WHERE e.class_id=cl.id AND e.organization_id=cl.organization_id AND e.campus_id IN (SELECT value FROM json_each(?2)) AND e.status='active') student_count FROM classes cl LEFT JOIN campuses c ON c.id=cl.campus_id LEFT JOIN academic_years y ON y.id=cl.academic_year_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id WHERE cl.organization_id=?1 AND (cl.campus_id IS NULL OR cl.campus_id IN (SELECT value FROM json_each(?2))) ORDER BY cl.sort_order,cl.name",
    )
      .bind(organizationId, campusScope)
      .all<AcademicsData["classes"][number]>(),
    env.DB.prepare(
      "SELECT s.*,cl.name class_name,g.name grade_name,c.name campus_name,(SELECT count(*) FROM enrollments e WHERE e.section_id=s.id AND e.organization_id=s.organization_id AND e.campus_id=s.campus_id AND e.status='active') student_count FROM sections s JOIN classes cl ON cl.id=s.class_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id JOIN campuses c ON c.id=s.campus_id WHERE s.organization_id=?1 AND s.campus_id IN (SELECT value FROM json_each(?2)) ORDER BY g.sort_order,cl.sort_order,s.name",
    )
      .bind(organizationId, campusScope)
      .all<AcademicsData["sections"][number]>(),
    env.DB.prepare(
      "SELECT id,name,code,is_main,'active' status FROM campuses WHERE organization_id=?1 AND id IN (SELECT value FROM json_each(?2)) AND status='active' ORDER BY is_main DESC,name",
    )
      .bind(organizationId, campusScope)
      .all<AcademicsData["campuses"][number]>(),
    env.DB.prepare(
      "SELECT s.*,(SELECT count(*) FROM curriculum_mappings m WHERE m.subject_id=s.id AND m.organization_id=s.organization_id AND (m.campus_id IS NULL OR m.campus_id IN (SELECT value FROM json_each(?2))) AND m.status='active') mapping_count,(SELECT count(DISTINCT a.staff_id) FROM teacher_subject_assignments a WHERE a.subject_id=s.id AND a.organization_id=s.organization_id AND a.campus_id IN (SELECT value FROM json_each(?2)) AND a.status='active') teacher_count FROM subjects s WHERE s.organization_id=?1 AND (s.campus_id IS NULL OR s.campus_id IN (SELECT value FROM json_each(?2))) ORDER BY s.name",
    )
      .bind(organizationId, campusScope)
      .all<AcademicsData["subjects"][number]>(),
    env.DB.prepare(
      "SELECT m.*,y.name academic_year_name,c.name campus_name,g.name grade_name,cl.name class_name,s.name subject_name,s.code subject_code,s.color FROM curriculum_mappings m JOIN academic_years y ON y.id=m.academic_year_id LEFT JOIN campuses c ON c.id=m.campus_id JOIN grade_levels g ON g.id=m.grade_level_id LEFT JOIN classes cl ON cl.id=m.class_id JOIN subjects s ON s.id=m.subject_id WHERE m.organization_id=?1 AND (coalesce(m.campus_id,cl.campus_id,s.campus_id) IS NULL OR coalesce(m.campus_id,cl.campus_id,s.campus_id) IN (SELECT value FROM json_each(?2))) ORDER BY y.starts_on DESC,g.sort_order,s.name",
    )
      .bind(organizationId, campusScope)
      .all<AcademicsData["curriculumMappings"][number]>(),
  ]);
  return {
    academicYears: academicYears.results,
    terms: terms.results,
    grades: grades.results,
    classes: classes.results,
    sections: sections.results,
    campuses: campuses.results,
    subjects: subjects.results,
    curriculumMappings: curriculumMappings.results,
    canManage: permissions.has("academics.manage"),
    canManageCurriculum: permissions.has("curriculum.manage"),
  };
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ portal?: string }>;
}) {
  const { portal } = await searchParams;
  if (portal !== "dashboard") {
    const publicData = await loadPublicLandingData();
    return <PublicLandingPage signInPath="/login" {...publicData} />;
  }

  const user = await getApplicationIdentity();
  if (!user) redirect("/login");
  if (user.provider === "chatgpt")
    await acceptPendingInvitation(user.email, user.displayName);
  const access = await authorize(undefined, {
    allowInactiveSubscription: true,
  });
  if (!access) {
    const schools = await getOrganizationChoices();
    if (schools.length > 1)
      return (
        <SchoolSelectionPanel schools={schools} userName={user.displayName} />
      );
    redirect(user.provider === "chatgpt" ? "/register" : "/login");
  }
  if (access.mustChangePassword) redirect("/account/password");
  if (!(await organizationAllowsDashboard(access.organizationId)))
    redirect("/subscription");
  await ensureDefaultRoles(access.organizationId);
  await Promise.all([
    ensureConfigurationAccess(access.organizationId),
    ensureSecurityAccess(access.organizationId),
    ensureStudentAccess(access.organizationId),
    ensureAdmissionAccess(access.organizationId),
    ensureStaffAccess(access.organizationId),
    ensureTimetableAccess(access.organizationId),
    ensureExaminationScheduleAccess(access.organizationId),
    ensureLearningAccess(access.organizationId),
    ensureCommunicationAccess(access.organizationId),
    ensurePortalAccess(access.organizationId),
    ensureOperationsAccess(access.organizationId),
    ensureAnalyticsAccess(access.organizationId),
    ensureReportsAccess(access.organizationId),
    ensureTemplatesAccess(access.organizationId),
    ensureFeeAccess(access.organizationId),
  ]);
  const refreshedAccess = (await authorize())!;
  const canViewAccess =
    refreshedAccess.organizationWide &&
    (refreshedAccess.permissions.has("users.view") ||
      refreshedAccess.permissions.has("roles.view"));
  const canViewConfiguration =
    refreshedAccess.organizationWide &&
    (refreshedAccess.permissions.has("settings.view") ||
      refreshedAccess.permissions.has("academic_years.view"));
  const canViewSecurity =
    refreshedAccess.organizationWide &&
    (refreshedAccess.permissions.has("audit.view") ||
      refreshedAccess.permissions.has("security.view"));
  const canViewMonitoring =
    refreshedAccess.organizationWide &&
    refreshedAccess.permissions.has("monitoring.view");
  const canViewStudents = refreshedAccess.permissions.has("students.view");
  const canViewAdmissions = refreshedAccess.permissions.has("admissions.view");
  const canViewStaff = refreshedAccess.permissions.has("staff.view");
  const canViewTeachers =
    refreshedAccess.organizationWide &&
    refreshedAccess.permissions.has("teacher_assignments.view");
  const canViewStaffAttendance = refreshedAccess.permissions.has(
    "staff_attendance.view",
  );
  const canViewPayroll =
    (refreshedAccess.organizationWide || Boolean(refreshedAccess.activeCampusId && !refreshedAccess.personalStaff && !refreshedAccess.personalStudent && !refreshedAccess.personalParent)) &&
    refreshedAccess.permissions.has("payroll.view");
  const canViewAcademics =
    refreshedAccess.organizationWide &&
    refreshedAccess.permissions.has("academics.view");
  const [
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
  ] = await Promise.all([
    canViewAccess
      ? loadAccessData(refreshedAccess.organizationId, refreshedAccess.organizationWide && refreshedAccess.permissions.has("users.edit"), refreshedAccess.activeCampusId ?? (refreshedAccess.organizationWide ? null : ""))
      : Promise.resolve(null),
    canViewConfiguration
      ? loadConfigurationData(refreshedAccess.organizationId,refreshedAccess.permissions.has("settings.edit"))
      : Promise.resolve(null),
    canViewSecurity
      ? loadSecurityData(refreshedAccess.organizationId)
      : Promise.resolve(null),
    canViewStudents
      ? loadStudentDirectoryData(
          refreshedAccess.organizationId,
          refreshedAccess.activeCampusId,
          refreshedAccess.campuses,
          refreshedAccess.organizationWide,
          refreshedAccess.permissions.has("enrollments.manage"),
        )
      : Promise.resolve(null),
    canViewAdmissions
      ? loadAdmissionsData(
          refreshedAccess.organizationId,
          dashboardCampusId(refreshedAccess),
        )
      : Promise.resolve(null),
    canViewStaff
      ? loadStaffDirectoryData(
          refreshedAccess.organizationId,
          refreshedAccess.permissions.has("staff.financial"),
          dashboardCampusId(refreshedAccess),
        )
      : Promise.resolve(null),
    canViewTeachers
      ? loadTeachersData(refreshedAccess.organizationId, refreshedAccess.activeCampusId ?? (refreshedAccess.organizationWide ? null : ""))
      : Promise.resolve(null),
    canViewStaffAttendance
      ? loadStaffAttendanceData(
          refreshedAccess.organizationId,
          refreshedAccess.linkedStaffId,
          refreshedAccess.activeCampusId ?? (refreshedAccess.organizationWide ? null : ""),
        )
      : Promise.resolve(null),
    canViewPayroll
      ? loadPayrollData(
          refreshedAccess.organizationId,
          refreshedAccess.permissions,
          refreshedAccess.activeCampusId ?? (refreshedAccess.organizationWide ? null : refreshedAccess.campuses[0]?.id ?? ""),
        )
      : Promise.resolve(null),
    canViewAcademics
      ? loadAcademicsData(
          refreshedAccess.organizationId,
          refreshedAccess.permissions,
          refreshedAccess.activeCampusId ? [refreshedAccess.activeCampusId] : [...refreshedAccess.allowedCampusIds],
        )
      : Promise.resolve(null),
    refreshedAccess.permissions.has("settings.edit")
      ? loadPublicContentData(refreshedAccess.organizationId)
      : Promise.resolve(null),
  ]);
  if (staffAttendanceData) {
    staffAttendanceData.selfService=Boolean(refreshedAccess.personalStaff||refreshedAccess.linkedStaffId&&!refreshedAccess.organizationWide);
    staffAttendanceData.canManage = !refreshedAccess.personalStaff&&refreshedAccess.permissions.has(
      "staff_attendance.manage",
    );
    staffAttendanceData.canCorrect = refreshedAccess.permissions.has(
      "staff_attendance.correct",
    );
  }
  const homeCampus = !refreshedAccess.organizationWide && refreshedAccess.permissions.has("students.view") &&
    refreshedAccess.permissions.has("fees.financial") && refreshedAccess.activeCampusId
    ? await env.DB.prepare(`SELECT
       (SELECT name FROM academic_years WHERE organization_id=?1 AND is_current=1 AND status!='archived' LIMIT 1) academicYear,
       (SELECT count(*) FROM classes WHERE organization_id=?1 AND status='active' AND code NOT LIKE 'DEMO-%' AND (campus_id=?2 OR campus_id IS NULL)) classes,
       (SELECT count(*) FROM sections WHERE organization_id=?1 AND status='active' AND code NOT LIKE 'DEMO-%' AND campus_id=?2) sections,
       (SELECT count(*) FROM subjects WHERE organization_id=?1 AND status='active' AND code NOT LIKE 'DEMO-%' AND (campus_id=?2 OR campus_id IS NULL)) subjects`)
       .bind(refreshedAccess.organizationId, refreshedAccess.activeCampusId)
       .first<{academicYear:string | null;classes:number;sections:number;subjects:number}>()
    : null;
  const appearance=await env.DB.prepare('SELECT dashboard_theme FROM users WHERE id=?1').bind(refreshedAccess.userId).first<{dashboard_theme:string}>();
  const studentPersonalProfile=refreshedAccess.personalStudent ? await loadStudentPersonalProfile(env.DB,refreshedAccess) : null;
  return (
    <DashboardShell
      initialStudentProfile={studentPersonalProfile}
      userId={refreshedAccess.userId}
      homeCampus={homeCampus}
      initialDashboardTheme={isDashboardTheme(appearance?.dashboard_theme)?appearance.dashboard_theme:'dark'}
      schoolName={refreshedAccess.schoolName}
      activeCampusId={refreshedAccess.activeCampusId}
      campuses={refreshedAccess.campuses}
      organizationWide={refreshedAccess.organizationWide}
      personalParent={refreshedAccess.personalParent}
      personalStudent={refreshedAccess.personalStudent}
      personalStaff={refreshedAccess.personalStaff}
      canViewPromotions={refreshedAccess.permissions.has("promotions.view")}
      canViewStudentAttendance={refreshedAccess.personalParent || refreshedAccess.personalStudent || refreshedAccess.permissions.has(
        "student_attendance.view",
      )}
      canViewTimetable={refreshedAccess.personalParent || refreshedAccess.personalStudent || refreshedAccess.permissions.has("timetable.view")}
      canViewExaminations={refreshedAccess.personalParent || refreshedAccess.personalStudent || refreshedAccess.permissions.has("examinations.view")}
      canViewLearning={refreshedAccess.permissions.has("learning.view")}
      canViewAssignments={!refreshedAccess.personalParent && !refreshedAccess.personalStudent && refreshedAccess.permissions.has("assignments.view")}
      canViewCommunications={refreshedAccess.permissions.has(
        "communications.view",
      )}
      canViewPortal={refreshedAccess.permissions.has("portal.view")}
      canViewOperations={refreshedAccess.permissions.has("operations.view")}
      canViewAnalytics={refreshedAccess.permissions.has("analytics.view")}
      canViewTemplates={refreshedAccess.permissions.has("templates.view")}
      canViewReports={refreshedAccess.permissions.has("reports.view")}
      canViewMonitoring={canViewMonitoring}
      canViewFees={refreshedAccess.permissions.has("fees.view")}
      canViewMigration={refreshedAccess.organizationWide && refreshedAccess.permissions.has("settings.edit")}
      userName={refreshedAccess.displayName}
      userEmail={refreshedAccess.email}
      userPhone={refreshedAccess.phone}
      userAvatarAssetId={refreshedAccess.avatarAssetId}
      identityProvider={refreshedAccess.identityProvider}
      signOutPath={
        refreshedAccess.identityProvider === "managed"
          ? "/api/auth/logout"
          : "/signout-with-chatgpt?return_to=/"
      }
      accessData={accessData}
      configurationData={configurationData}
      securityData={securityData}
      studentDirectoryData={studentDirectoryData}
      admissionsData={admissionsData}
      staffDirectoryData={staffDirectoryData}
      teachersData={teachersData}
      staffAttendanceData={staffAttendanceData}
      payrollData={payrollData}
      academicsData={academicsData}
      publicContentData={publicContentData}
    />
  );
}
