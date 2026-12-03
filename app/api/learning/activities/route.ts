import { env } from "cloudflare:workers";
import { authorize, canAccessCampus, type AuthzContext } from "../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin, safeMetadata } from "../../../../lib/security";

export const dynamic = "force-dynamic";
const clean = (value: unknown, max = 4000) => String(value ?? "").trim().slice(0, max);
const array = (value: unknown) => Array.isArray(value) ? [...new Set(value.map(v => clean(v, 80)).filter(Boolean))].slice(0, 100) : [];
const teacherScoped = (auth: AuthzContext) => Boolean(auth.linkedStaffId && !auth.organizationWide);

async function canTeach(auth: AuthzContext, campusId: string, yearId: string, classId: string, sectionId: string | null, subjectId: string) {
  if (!canAccessCampus(auth, campusId)) return false;
  const validScope = await env.DB.prepare("SELECT cl.id FROM classes cl JOIN academic_years y ON y.id=?2 AND y.organization_id=cl.organization_id JOIN subjects su ON su.id=?3 AND su.organization_id=cl.organization_id LEFT JOIN sections se ON se.id=?4 AND se.class_id=cl.id AND se.organization_id=cl.organization_id WHERE cl.id=?1 AND cl.organization_id=?5 AND (cl.campus_id IS NULL OR cl.campus_id=?6) AND (?4 IS NULL OR se.id IS NOT NULL)").bind(classId, yearId, subjectId, sectionId, auth.organizationId, campusId).first();
  if (!validScope) return false;
  if (!teacherScoped(auth)) return true;
  return Boolean(await env.DB.prepare("SELECT id FROM teacher_subject_assignments WHERE organization_id=?1 AND staff_id=?2 AND academic_year_id=?3 AND campus_id=?4 AND class_id=?5 AND subject_id=?6 AND (section_id IS NULL OR section_id=?7) AND status='active' LIMIT 1").bind(auth.organizationId, auth.linkedStaffId, yearId, campusId, classId, subjectId, sectionId).first());
}

async function owned(auth: AuthzContext, id: string) {
  const row = await env.DB.prepare("SELECT * FROM assignments WHERE id=?1 AND organization_id=?2 AND activity_type!='study_worksheet'").bind(id, auth.organizationId).first<Record<string, string | number | null>>();
  if (!row || !canAccessCampus(auth, String(row.campus_id))) return null;
  if (teacherScoped(auth) && row.created_by !== auth.userId) return null;
  return row;
}

async function audit(auth: AuthzContext, action: string, id: string, campusId: string, metadata: Record<string, unknown> = {}) {
  await env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,'assignment',?6,'success',?7)").bind(crypto.randomUUID(), auth.organizationId, campusId, auth.userId, action, id, safeMetadata(metadata)).run();
}

export async function GET() {
  const auth = await authorize("assignments.view");
  if ((auth?.linkedStudentId || auth?.linkedGuardianId) && !auth?.organizationWide) return Response.json({error:"Use your personal student learning workspace."},{status:403});

  if (!auth) return Response.json({ error: "Permission denied." }, { status: 403 });
  const campus = auth.activeCampusId || "", staff = auth.linkedStaffId || "", restricted = teacherScoped(auth);
  const scope = restricted ? " AND a.created_by=?3" : "";
  const bind = restricted ? [auth.organizationId, campus, staff] : [auth.organizationId, campus];
  const [activities, targets, resources, links, objectives, objectiveLinks, years, classes, sections, subjects, students, attachments] = await Promise.all([
    env.DB.prepare(`SELECT a.*,c.name campus_name,y.name academic_year_name,cl.name class_name,se.name section_name,s.name subject_name,u.display_name created_by_name,(SELECT count(*) FROM assignment_targets t WHERE t.assignment_id=a.id) target_count FROM assignments a JOIN campuses c ON c.id=a.campus_id JOIN academic_years y ON y.id=a.academic_year_id JOIN classes cl ON cl.id=a.class_id LEFT JOIN sections se ON se.id=a.section_id JOIN subjects s ON s.id=a.subject_id JOIN users u ON u.id=a.created_by WHERE a.organization_id=?1 AND (?2='' OR a.campus_id=?2)${scope} ORDER BY a.is_template,a.updated_at DESC LIMIT 500`).bind(...bind).all(),
    env.DB.prepare("SELECT t.*,cl.name class_name,se.name section_name,trim(coalesce(st.first_name,'')||' '||coalesce(st.last_name,'')) student_name,st.admission_number FROM assignment_targets t JOIN classes cl ON cl.id=t.class_id LEFT JOIN sections se ON se.id=t.section_id LEFT JOIN students st ON st.id=t.student_id WHERE t.organization_id=?1").bind(auth.organizationId).all(),
    env.DB.prepare("SELECT id,title name,resource_type FROM learning_resources WHERE organization_id=?1 AND status='published' AND (?2='' OR campus_id IS NULL OR campus_id=?2) ORDER BY title").bind(auth.organizationId, campus).all(),
    env.DB.prepare("SELECT ar.assignment_id,ar.resource_id,lr.title resource_name FROM assignment_resources ar JOIN assignments a ON a.id=ar.assignment_id JOIN learning_resources lr ON lr.id=ar.resource_id WHERE a.organization_id=?1").bind(auth.organizationId).all(),
    env.DB.prepare("SELECT id,code,title,grade_level_id,subject_id FROM learning_objectives WHERE organization_id=?1 AND status='approved' ORDER BY code").bind(auth.organizationId).all(),
    env.DB.prepare("SELECT ao.assignment_id,ao.objective_id FROM assignment_objectives ao JOIN assignments a ON a.id=ao.assignment_id WHERE a.organization_id=?1").bind(auth.organizationId).all(),
    env.DB.prepare("SELECT id,name,is_current FROM academic_years WHERE organization_id=?1 AND status='active' ORDER BY starts_on DESC").bind(auth.organizationId).all(),
    env.DB.prepare("SELECT cl.id,CASE WHEN g.name IS NULL THEN cl.name ELSE g.name||' — '||cl.name END name,cl.campus_id,cl.academic_year_id,cl.grade_level_id FROM classes cl LEFT JOIN grade_levels g ON g.id=cl.grade_level_id WHERE cl.organization_id=?1 AND cl.status='active' AND (?2='' OR cl.campus_id IS NULL OR cl.campus_id=?2) ORDER BY g.sort_order,cl.sort_order").bind(auth.organizationId,campus).all(),
    env.DB.prepare("SELECT se.id,se.name,se.class_id,se.campus_id FROM sections se WHERE se.organization_id=?1 AND se.status='active' AND (?2='' OR se.campus_id=?2) ORDER BY se.name").bind(auth.organizationId,campus).all(),
    env.DB.prepare("SELECT id,name,code FROM subjects WHERE organization_id=?1 AND status='active' AND (?2='' OR campus_id IS NULL OR campus_id=?2) ORDER BY name").bind(auth.organizationId,campus).all(),
    env.DB.prepare("SELECT st.id,trim(st.first_name||' '||coalesce(st.last_name,'')) name,st.admission_number,e.campus_id,e.academic_year_id,e.class_id,e.section_id FROM students st JOIN enrollments e ON e.student_id=st.id AND e.organization_id=st.organization_id WHERE st.organization_id=?1 AND st.enrollment_status='active' AND e.status='active' AND (?2='' OR e.campus_id=?2) ORDER BY name").bind(auth.organizationId,campus).all(),
    env.DB.prepare("SELECT aa.id,aa.assignment_id,sa.original_name,sa.size_bytes FROM assignment_attachments aa JOIN storage_assets sa ON sa.id=aa.asset_id JOIN assignments a ON a.id=aa.assignment_id WHERE aa.organization_id=?1").bind(auth.organizationId).all(),
  ]);
  const visibleAssignments = new Set(activities.results.map(a=>a.id));
  return Response.json({ activities: activities.results, targets: targets.results.filter(row=>visibleAssignments.has(row.assignment_id)), resources: resources.results, resourceLinks: links.results.filter(row=>visibleAssignments.has(row.assignment_id)), objectives: objectives.results, objectiveLinks: objectiveLinks.results.filter(row=>visibleAssignments.has(row.assignment_id)), academicYears: years.results, classes: classes.results, sections: sections.results, subjects: subjects.results, students: students.results, attachments: attachments.results.filter(row=>visibleAssignments.has(row.assignment_id)), campuses: auth.campuses.filter(c=>!campus||c.id===campus), activeCampusId: auth.activeCampusId, canManage: auth.permissions.has("assignments.manage"), teacherScoped: restricted }, { headers: { "cache-control": "private, no-store" } });
}

function payload(body: Record<string, unknown>, auth: AuthzContext) {
  const available = body.availableFrom ? Date.parse(String(body.availableFrom)) : null, due = body.dueAt ? Date.parse(String(body.dueAt)) : null;
  return { campusId: clean(body.campusId, 80) || auth.activeCampusId || "", academicYearId: clean(body.academicYearId, 80), classId: clean(body.classId, 80), sectionIds: array(body.sectionIds), studentId: clean(body.studentId, 80) || null, subjectId: clean(body.subjectId, 80), kind: clean(body.kind, 20) === "homework" ? "homework" : "assignment", activityType: ["practice","homework","project","quiz","discussion","reading","creative"].includes(clean(body.activityType, 30)) ? clean(body.activityType, 30) : "practice", title: clean(body.title, 160), instructions: clean(body.instructions) || null, externalUrl: clean(body.externalUrl, 1000) || null, assignedOn: clean(body.assignedOn, 10), availableFrom: Number.isFinite(available) ? available : null, dueAt: Number.isFinite(due) ? due : null, estimatedMinutes: Math.max(1, Math.min(1440, Number(body.estimatedMinutes) || 30)), maxPoints: Math.max(1, Math.min(10000, Number(body.maxPoints) || 100)), priority: ["low","normal","high"].includes(clean(body.priority, 20)) ? clean(body.priority, 20) : "normal", allowLate: body.allowLate === true || body.allowLate === "on", isTemplate: body.isTemplate === true, status: ["draft","scheduled","published","closed"].includes(clean(body.status, 20)) ? clean(body.status, 20) : "draft", resourceIds: array(body.resourceIds), objectiveIds: array(body.objectiveIds) };
}

async function syncRelations(auth: AuthzContext, id: string, v: ReturnType<typeof payload>) {
  const targetSections = v.sectionIds.length ? v.sectionIds : [null];
  const statements = [env.DB.prepare("DELETE FROM assignment_targets WHERE organization_id=?1 AND assignment_id=?2").bind(auth.organizationId, id), env.DB.prepare("DELETE FROM assignment_resources WHERE assignment_id=?1").bind(id), env.DB.prepare("DELETE FROM assignment_objectives WHERE organization_id=?1 AND assignment_id=?2").bind(auth.organizationId, id)];
  for (const sectionId of targetSections) statements.push(env.DB.prepare("INSERT INTO assignment_targets (id,organization_id,assignment_id,campus_id,class_id,section_id,student_id) VALUES (?1,?2,?3,?4,?5,?6,?7)").bind(crypto.randomUUID(), auth.organizationId, id, v.campusId, v.classId, sectionId, v.studentId));
  for (const resourceId of v.resourceIds) statements.push(env.DB.prepare("INSERT INTO assignment_resources (assignment_id,resource_id) SELECT ?1,id FROM learning_resources WHERE id=?2 AND organization_id=?3 AND status='published'").bind(id, resourceId, auth.organizationId));
  for (const objectiveId of v.objectiveIds) statements.push(env.DB.prepare("INSERT INTO assignment_objectives (organization_id,assignment_id,objective_id) SELECT ?1,?2,id FROM learning_objectives WHERE id=?3 AND organization_id=?1 AND status='approved'").bind(auth.organizationId, id, objectiveId));
  await env.DB.batch(statements);
}

async function save(request: Request, editing: boolean) {
  const origin = requireSameOrigin(request); if (origin) return origin;
  const auth = await authorize("assignments.manage"); if (!auth) return Response.json({ error: "Activity management permission is required." }, { status: 403 });
  if (!await enforceRateLimit(auth, "lms.activities.write", 80, 300)) return Response.json({ error: "Too many changes. Try again shortly." }, { status: 429 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null; if (!body) return Response.json({ error: "Enter activity details." }, { status: 400 });
  const id = editing ? clean(body.id, 80) : crypto.randomUUID(); if (editing && !await owned(auth, id)) return Response.json({ error: "Activity not found or not editable." }, { status: 404 });
  const v = payload(body, auth), primarySection = v.sectionIds[0] || null;
  if (!v.title || !v.campusId || !v.academicYearId || !v.classId || !v.subjectId || !/^\d{4}-\d{2}-\d{2}$/.test(v.assignedOn) || (v.externalUrl && !/^https?:\/\//i.test(v.externalUrl)) || (v.availableFrom && v.dueAt && v.dueAt <= v.availableFrom) || !await canTeach(auth, v.campusId, v.academicYearId, v.classId, primarySection, v.subjectId)) return Response.json({ error: "Complete the academic target, valid dates and activity details." }, { status: 400 });
  const now = Date.now(), published = v.status === "published" ? now : null;
  if (editing) await env.DB.prepare("UPDATE assignments SET campus_id=?1,academic_year_id=?2,class_id=?3,section_id=?4,subject_id=?5,kind=?6,title=?7,instructions=?8,external_url=?9,assigned_on=?10,due_at=?11,max_points=?12,status=?13,published_at=CASE WHEN ?13='published' THEN COALESCE(published_at,?14) ELSE published_at END,activity_type=?15,available_from=?16,estimated_minutes=?17,priority=?18,allow_late_submission=?19,is_template=?20,updated_at=?14 WHERE id=?21 AND organization_id=?22").bind(v.campusId,v.academicYearId,v.classId,primarySection,v.subjectId,v.kind,v.title,v.instructions,v.externalUrl,v.assignedOn,v.dueAt,v.maxPoints,v.status,now,v.activityType,v.availableFrom,v.estimatedMinutes,v.priority,v.allowLate?1:0,v.isTemplate?1:0,id,auth.organizationId).run();
  else await env.DB.prepare("INSERT INTO assignments (id,organization_id,campus_id,academic_year_id,class_id,section_id,subject_id,kind,title,instructions,external_url,assigned_on,due_at,max_points,status,published_at,created_by,activity_type,available_from,estimated_minutes,priority,allow_late_submission,is_template) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23)").bind(id,auth.organizationId,v.campusId,v.academicYearId,v.classId,primarySection,v.subjectId,v.kind,v.title,v.instructions,v.externalUrl,v.assignedOn,v.dueAt,v.maxPoints,v.status,published,auth.userId,v.activityType,v.availableFrom,v.estimatedMinutes,v.priority,v.allowLate?1:0,v.isTemplate?1:0).run();
  await syncRelations(auth, id, v); await audit(auth, editing ? "learning.activity.update" : "learning.activity.create", id, v.campusId, { status: v.status, targets: Math.max(1,v.sectionIds.length), resources: v.resourceIds.length });
  return Response.json({ ok: true, id });
}

export async function POST(request: Request) {
  const copy = request.clone(), body = await copy.json().catch(() => null) as Record<string, unknown> | null;
  if (body?.action !== "duplicate") return save(request, false);
  const origin = requireSameOrigin(request); if (origin) return origin; const auth = await authorize("assignments.manage"), sourceId = clean(body.id,80); if (!auth) return Response.json({error:"Permission denied."},{status:403}); const source = await owned(auth,sourceId); if(!source)return Response.json({error:"Activity not found."},{status:404});
  const id=crypto.randomUUID(),now=Date.now(); await env.DB.batch([env.DB.prepare("INSERT INTO assignments (id,organization_id,campus_id,academic_year_id,class_id,section_id,subject_id,kind,target_student_id,title,instructions,external_url,assigned_on,due_at,max_points,status,created_by,activity_type,available_from,estimated_minutes,priority,allow_late_submission,is_template,copied_from_id) SELECT ?1,organization_id,campus_id,academic_year_id,class_id,section_id,subject_id,kind,target_student_id,title||' (Copy)',instructions,external_url,date('now'),NULL,max_points,'draft',?2,activity_type,NULL,estimated_minutes,priority,allow_late_submission,0,id FROM assignments WHERE id=?3 AND organization_id=?4").bind(id,auth.userId,sourceId,auth.organizationId),env.DB.prepare("INSERT INTO assignment_targets (id,organization_id,assignment_id,campus_id,class_id,section_id,student_id) SELECT lower(hex(randomblob(16))),organization_id,?1,campus_id,class_id,section_id,student_id FROM assignment_targets WHERE assignment_id=?2 AND organization_id=?3").bind(id,sourceId,auth.organizationId),env.DB.prepare("INSERT INTO assignment_resources (assignment_id,resource_id) SELECT ?1,resource_id FROM assignment_resources WHERE assignment_id=?2").bind(id,sourceId),env.DB.prepare("INSERT INTO assignment_objectives (organization_id,assignment_id,objective_id) SELECT organization_id,?1,objective_id FROM assignment_objectives WHERE assignment_id=?2 AND organization_id=?3").bind(id,sourceId,auth.organizationId)]); await audit(auth,"learning.activity.duplicate",id,String(source.campus_id),{sourceId,now}); return Response.json({ok:true,id});
}
export async function PATCH(request: Request) { return save(request, true); }
export async function DELETE(request: Request) { const origin=requireSameOrigin(request);if(origin)return origin;const auth=await authorize("assignments.manage"),id=clean(new URL(request.url).searchParams.get("id"),80),row=auth&&await owned(auth,id);if(!auth||!row)return Response.json({error:"Activity not found or not editable."},{status:404});await env.DB.prepare("UPDATE assignments SET status='archived',updated_at=?1 WHERE id=?2 AND organization_id=?3").bind(Date.now(),id,auth.organizationId).run();await audit(auth,"learning.activity.archive",id,String(row.campus_id));return Response.json({ok:true}); }
