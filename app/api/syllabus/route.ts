import { env } from "cloudflare:workers";
import {
  authorize,
  canAccessCampus,
  type AuthzContext,
} from "../../../lib/authorization";
import {
  enforceRateLimit,
  requireSameOrigin,
  safeMetadata,
} from "../../../lib/security";

export const dynamic = "force-dynamic";

const clean = (value: unknown, max = 1000) =>
  String(value ?? "")
    .trim()
    .slice(0, max);
const validDate = /^\d{4}-\d{2}-\d{2}$/;
const coverageStatuses = new Set(["not_started", "in_progress", "completed"]);
const teacherScoped = (auth: AuthzContext) =>
  !!auth.linkedStaffId && !auth.organizationWide;

type ItemRow = {
  id: string;
  campus_id: string;
  academic_year_id: string;
  class_id: string;
  section_id: string | null;
  subject_id: string;
  title: string;
  description: string | null;
  sequence_no: number;
  planned_start: string | null;
  planned_end: string | null;
  coverage_status: string;
  completed_on: string | null;
  coverage_notes: string | null;
};

async function targetAllowed(
  auth: AuthzContext,
  campusId: string,
  academicYearId: string,
  classId: string,
  sectionId: string | null,
  subjectId: string,
) {
  if (!canAccessCampus(auth, campusId)) return false;
  const base = await env.DB.prepare(
    "SELECT cl.id FROM classes cl JOIN academic_years y ON y.id=?2 AND y.organization_id=cl.organization_id JOIN subjects su ON su.id=?3 AND su.organization_id=cl.organization_id LEFT JOIN sections se ON se.id=?4 AND se.class_id=cl.id AND se.organization_id=cl.organization_id AND se.campus_id=?6 WHERE cl.id=?1 AND cl.organization_id=?5 AND (cl.campus_id IS NULL OR cl.campus_id=?6) AND (cl.academic_year_id IS NULL OR cl.academic_year_id=?2) AND (?4 IS NULL OR se.id IS NOT NULL)",
  )
    .bind(
      classId,
      academicYearId,
      subjectId,
      sectionId,
      auth.organizationId,
      campusId,
    )
    .first();
  if (!base) return false;
  if (!teacherScoped(auth)) return true;
  return !!(await env.DB.prepare(
    "SELECT id FROM teacher_subject_assignments WHERE organization_id=?1 AND staff_id=?2 AND academic_year_id=?3 AND campus_id=?4 AND class_id=?5 AND subject_id=?6 AND (section_id IS NULL OR section_id=?7) AND status='active' LIMIT 1",
  )
    .bind(
      auth.organizationId,
      auth.linkedStaffId,
      academicYearId,
      campusId,
      classId,
      subjectId,
      sectionId,
    )
    .first());
}

async function ownedItem(auth: AuthzContext, id: string) {
  const item = await env.DB.prepare(
    "SELECT id,campus_id,academic_year_id,class_id,section_id,subject_id,title,description,sequence_no,planned_start,planned_end,coverage_status,completed_on,coverage_notes FROM syllabus_items WHERE id=?1 AND organization_id=?2 AND status='active'",
  )
    .bind(id, auth.organizationId)
    .first<ItemRow>();
  if (!item || !canAccessCampus(auth, item.campus_id)) return null;
  if (
    teacherScoped(auth) &&
    !(await targetAllowed(
      auth,
      item.campus_id,
      item.academic_year_id,
      item.class_id,
      item.section_id,
      item.subject_id,
    ))
  )
    return null;
  return item;
}

function readValues(body: Record<string, unknown>, existing?: ItemRow) {
  const value = (key: keyof ItemRow, bodyKey: string) =>
    body[bodyKey] === undefined ? existing?.[key] : body[bodyKey];
  const campusId = clean(value("campus_id", "campusId"), 80);
  const academicYearId = clean(value("academic_year_id", "academicYearId"), 80);
  const classId = clean(value("class_id", "classId"), 80);
  const sectionId = clean(value("section_id", "sectionId"), 80) || null;
  const subjectId = clean(value("subject_id", "subjectId"), 80);
  const title = clean(value("title", "title"), 180);
  const description = clean(value("description", "description"), 3000) || null;
  const sequenceNo = Math.max(
    1,
    Math.min(999, Number(value("sequence_no", "sequenceNo")) || 1),
  );
  const plannedStart = clean(value("planned_start", "plannedStart"), 10) || null;
  const plannedEnd = clean(value("planned_end", "plannedEnd"), 10) || null;
  const proposedStatus = clean(value("coverage_status", "coverageStatus"), 30);
  const coverageStatus = coverageStatuses.has(proposedStatus)
    ? proposedStatus
    : "not_started";
  const completedOn =
    coverageStatus === "completed"
      ? clean(value("completed_on", "completedOn"), 10) ||
        new Date().toISOString().slice(0, 10)
      : null;
  const coverageNotes = clean(value("coverage_notes", "coverageNotes"), 2000) || null;
  return {
    campusId,
    academicYearId,
    classId,
    sectionId,
    subjectId,
    title,
    description,
    sequenceNo,
    plannedStart,
    plannedEnd,
    coverageStatus,
    completedOn,
    coverageNotes,
  };
}

function validateValues(v: ReturnType<typeof readValues>) {
  if (!v.campusId || !v.academicYearId || !v.classId || !v.subjectId || !v.title)
    return "Select the campus, academic year, class and subject, then enter the syllabus item.";
  if (v.plannedStart && !validDate.test(v.plannedStart)) return "Enter a valid planned start date.";
  if (v.plannedEnd && !validDate.test(v.plannedEnd)) return "Enter a valid planned completion date.";
  if (v.completedOn && !validDate.test(v.completedOn)) return "Enter a valid completion date.";
  if (v.plannedStart && v.plannedEnd && v.plannedEnd < v.plannedStart)
    return "The planned completion date cannot be earlier than the start date.";
  return null;
}

export async function GET(request:Request) {
  const archived = new URL(request.url).searchParams.get("view") === "archived";
  const auth = await authorize("learning.view");
  if ((auth?.linkedStudentId || auth?.linkedGuardianId) && !auth?.organizationWide) return Response.json({error:"Use your personal student learning workspace."},{status:403});

  if (!auth)
    return Response.json(
      { error: "You do not have permission to view syllabus coverage." },
      { status: 403 },
    );
  const campusId = auth.activeCampusId || "";
  const restricted = teacherScoped(auth);
  const staffId = auth.linkedStaffId || "";
  const itemScope = restricted
    ? " AND EXISTS (SELECT 1 FROM teacher_subject_assignments ta WHERE ta.organization_id=x.organization_id AND ta.staff_id=?3 AND ta.academic_year_id=x.academic_year_id AND ta.campus_id=x.campus_id AND ta.class_id=x.class_id AND ta.subject_id=x.subject_id AND (ta.section_id IS NULL OR x.section_id IS NULL OR ta.section_id=x.section_id) AND ta.status='active')"
    : "";
  const itemBindings = restricted
    ? [auth.organizationId, campusId, staffId]
    : [auth.organizationId, campusId];
  const [items, years, classes, sections, subjects] = await Promise.all([
    env.DB.prepare(
      `SELECT x.*,c.name campus_name,y.name academic_year_name,cl.name class_name,g.name grade_name,se.name section_name,su.name subject_name,su.code subject_code,u.display_name updated_by_name FROM syllabus_items x JOIN campuses c ON c.id=x.campus_id JOIN academic_years y ON y.id=x.academic_year_id JOIN classes cl ON cl.id=x.class_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id LEFT JOIN sections se ON se.id=x.section_id JOIN subjects su ON su.id=x.subject_id LEFT JOIN users u ON u.id=coalesce(x.updated_by,x.created_by) WHERE x.organization_id=?1 AND x.status='${archived ? "archived" : "active"}' AND (?2='' OR x.campus_id=?2)${itemScope} ORDER BY g.sort_order,cl.sort_order,se.name,su.name,x.sequence_no,x.title LIMIT 500`,
    )
      .bind(...itemBindings)
      .all(),
    env.DB.prepare(
      "SELECT id,name,is_current FROM academic_years WHERE organization_id=?1 AND status='active' ORDER BY starts_on DESC",
    )
      .bind(auth.organizationId)
      .all(),
    restricted
      ? env.DB.prepare(
          "SELECT cl.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name ELSE g.name||' — '||cl.name END name,cl.campus_id,cl.academic_year_id FROM teacher_subject_assignments ta JOIN classes cl ON cl.id=ta.class_id AND cl.organization_id=ta.organization_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id WHERE ta.organization_id=?1 AND ta.staff_id=?2 AND ta.status='active' GROUP BY cl.id ORDER BY g.sort_order,cl.sort_order,cl.name",
        )
          .bind(auth.organizationId, staffId)
          .all()
      : env.DB.prepare(
          "SELECT cl.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name ELSE g.name||' — '||cl.name END name,cl.campus_id,cl.academic_year_id FROM classes cl LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id WHERE cl.organization_id=?1 AND cl.status='active' ORDER BY g.sort_order,cl.sort_order,cl.name",
        )
          .bind(auth.organizationId)
          .all(),
    restricted
      ? env.DB.prepare(
          "SELECT se.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name||' — '||se.name ELSE g.name||' — '||cl.name||' — '||se.name END name,se.class_id,se.campus_id FROM teacher_subject_assignments ta JOIN sections se ON se.class_id=ta.class_id AND se.organization_id=ta.organization_id AND (ta.section_id IS NULL OR ta.section_id=se.id) JOIN classes cl ON cl.id=se.class_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id WHERE ta.organization_id=?1 AND ta.staff_id=?2 AND ta.status='active' AND se.status='active' GROUP BY se.id ORDER BY g.sort_order,cl.sort_order,se.name",
        )
          .bind(auth.organizationId, staffId)
          .all()
      : env.DB.prepare(
          "SELECT se.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name||' — '||se.name ELSE g.name||' — '||cl.name||' — '||se.name END name,se.class_id,se.campus_id FROM sections se JOIN classes cl ON cl.id=se.class_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id WHERE se.organization_id=?1 AND se.status='active' ORDER BY g.sort_order,cl.sort_order,se.name",
        )
          .bind(auth.organizationId)
          .all(),
    restricted
      ? env.DB.prepare(
          "SELECT DISTINCT su.id,su.name,su.code FROM teacher_subject_assignments ta JOIN subjects su ON su.id=ta.subject_id WHERE ta.organization_id=?1 AND ta.staff_id=?2 AND ta.status='active' ORDER BY su.name",
        )
          .bind(auth.organizationId, staffId)
          .all()
      : env.DB.prepare(
          "SELECT id,name,code FROM subjects WHERE organization_id=?1 AND status='active' ORDER BY name",
        )
          .bind(auth.organizationId)
          .all(),
  ]);
  return Response.json(
    {
      items: items.results,
      academicYears: years.results,
      classes: classes.results,
      sections: sections.results,
      subjects: subjects.results,
      campuses: auth.campuses,
      activeCampusId: auth.activeCampusId,
      canManage: auth.permissions.has("resources.manage"),
      teacherScoped: restricted,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("resources.manage");
  if (!auth)
    return Response.json({ error: "You do not have permission for this action." }, { status: 403 });
  if (!(await enforceRateLimit(auth, "syllabus.create", 60, 300)))
    return Response.json({ error: "Too many syllabus changes. Try again shortly." }, { status: 429 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "Invalid request." }, { status: 400 });
  const v = readValues(body);
  const error = validateValues(v);
  if (error) return Response.json({ error }, { status: 400 });
  if (!(await targetAllowed(auth, v.campusId, v.academicYearId, v.classId, v.sectionId, v.subjectId)))
    return Response.json({ error: "This syllabus target is not available to your account." }, { status: 403 });
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO syllabus_items (id,organization_id,campus_id,academic_year_id,class_id,section_id,subject_id,title,description,sequence_no,planned_start,planned_end,coverage_status,completed_on,coverage_notes,created_by,updated_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?16)",
    ).bind(id, auth.organizationId, v.campusId, v.academicYearId, v.classId, v.sectionId, v.subjectId, v.title, v.description, v.sequenceNo, v.plannedStart, v.plannedEnd, v.coverageStatus, v.completedOn, v.coverageNotes, auth.userId),
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'syllabus.item.create','syllabus_item',?5,'success',?6)",
    ).bind(crypto.randomUUID(), auth.organizationId, v.campusId, auth.userId, id, safeMetadata({ title: v.title, coverageStatus: v.coverageStatus })),
  ]);
  return Response.json({ ok: true, id });
}

export async function PATCH(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("resources.manage");
  if (!auth)
    return Response.json({ error: "You do not have permission for this action." }, { status: 403 });
  if (!(await enforceRateLimit(auth, "syllabus.update", 100, 300)))
    return Response.json({ error: "Too many syllabus changes. Try again shortly." }, { status: 429 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const id = clean(body?.id, 80);
  const existing = id ? await ownedItem(auth, id) : null;
  if (!body || !existing) return Response.json({ error: "Syllabus item not found." }, { status: 404 });
  const v = readValues(body, existing);
  const error = validateValues(v);
  if (error) return Response.json({ error }, { status: 400 });
  if (!(await targetAllowed(auth, v.campusId, v.academicYearId, v.classId, v.sectionId, v.subjectId)))
    return Response.json({ error: "This syllabus target is not available to your account." }, { status: 403 });
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE syllabus_items SET campus_id=?1,academic_year_id=?2,class_id=?3,section_id=?4,subject_id=?5,title=?6,description=?7,sequence_no=?8,planned_start=?9,planned_end=?10,coverage_status=?11,completed_on=?12,coverage_notes=?13,updated_by=?14,updated_at=unixepoch()*1000 WHERE id=?15 AND organization_id=?16 AND status='active'",
    ).bind(v.campusId, v.academicYearId, v.classId, v.sectionId, v.subjectId, v.title, v.description, v.sequenceNo, v.plannedStart, v.plannedEnd, v.coverageStatus, v.completedOn, v.coverageNotes, auth.userId, id, auth.organizationId),
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'syllabus.item.update','syllabus_item',?5,'success',?6)",
    ).bind(crypto.randomUUID(), auth.organizationId, v.campusId, auth.userId, id, safeMetadata({ title: v.title, coverageStatus: v.coverageStatus })),
  ]);
  return Response.json({ ok: true });
}

export async function DELETE(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("resources.manage");
  if (!auth)
    return Response.json({ error: "You do not have permission for this action." }, { status: 403 });
  const id = clean(new URL(request.url).searchParams.get("id"), 80);
  const item = id ? await ownedItem(auth, id) : null;
  if (!item) return Response.json({ error: "Syllabus item not found." }, { status: 404 });
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE syllabus_items SET status='archived',updated_by=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3",
    ).bind(auth.userId, id, auth.organizationId),
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'syllabus.item.archive','syllabus_item',?5,'success')",
    ).bind(crypto.randomUUID(), auth.organizationId, item.campus_id, auth.userId, id),
  ]);
  return Response.json({ ok: true });
}
