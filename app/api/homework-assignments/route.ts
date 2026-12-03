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
const teacherScoped = (auth: AuthzContext) =>
  !!auth.linkedStaffId && !auth.organizationWide;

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

async function ownedAssignment(auth: AuthzContext, id: string) {
  const row = await env.DB.prepare(
    "SELECT id,campus_id,academic_year_id,class_id,section_id,subject_id,created_by,activity_type FROM assignments WHERE id=?1 AND organization_id=?2",
  )
    .bind(id, auth.organizationId)
    .first<{
      id: string;
      campus_id: string;
      academic_year_id: string;
      class_id: string;
      section_id: string | null;
      subject_id: string;
      activity_type: string;
      created_by: string;
    }>();
  if (!row || (auth.activeCampusId && auth.activeCampusId !== row.campus_id) || !canAccessCampus(auth, row.campus_id)) return null;
  if (
    teacherScoped(auth) &&
    (row.created_by !== auth.userId ||
      !(await targetAllowed(
        auth,
        row.campus_id,
        row.academic_year_id,
        row.class_id,
        row.section_id,
        row.subject_id,
      )))
  )
    return null;
  return row;
}

async function studentTargetAllowed(
  auth: AuthzContext,
  studentId: string | null,
  campusId: string,
  academicYearId: string,
  classId: string,
  sectionId: string | null,
) {
  if (!studentId) return true;
  return !!(await env.DB.prepare(
    "SELECT e.id FROM enrollments e JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id WHERE e.organization_id=?1 AND e.student_id=?2 AND e.campus_id=?3 AND e.academic_year_id=?4 AND e.class_id=?5 AND e.status='active' AND s.enrollment_status='active' AND (?6 IS NULL OR e.section_id=?6) LIMIT 1",
  )
    .bind(
      auth.organizationId,
      studentId,
      campusId,
      academicYearId,
      classId,
      sectionId,
    )
    .first());
}

export async function GET(request: Request) {
  const auth = await authorize("assignments.view");
  if ((auth?.linkedStudentId || auth?.linkedGuardianId) && !auth?.organizationWide) return Response.json({error:"Use your personal student learning workspace."},{status:403});

  if (!auth)
    return Response.json(
      { error: "You do not have permission to view homework and assignments." },
      { status: 403 },
    );
  const kind =
    new URL(request.url).searchParams.get("kind") === "homework"
      ? "homework"
      : "assignment";
  const restricted = teacherScoped(auth),
    campusId = auth.activeCampusId || (auth.organizationWide ? "" : "__no_dashboard_campus__"),
    staffId = auth.linkedStaffId || "";
  const scope = restricted
    ? " AND EXISTS (SELECT 1 FROM teacher_subject_assignments ta WHERE ta.organization_id=x.organization_id AND ta.staff_id=?4 AND ta.campus_id=x.campus_id AND ta.academic_year_id=x.academic_year_id AND ta.class_id=x.class_id AND ta.subject_id=x.subject_id AND (ta.section_id IS NULL OR x.section_id IS NULL OR ta.section_id=x.section_id) AND ta.status='active')"
    : "";
  const bindings = restricted
    ? [auth.organizationId, campusId, kind, staffId]
    : [auth.organizationId, campusId, kind];
  const [
    assignments,
    years,
    classes,
    sections,
    subjects,
    resources,
    students,
    attachments,
  ] = await Promise.all([
    env.DB.prepare(
      `SELECT x.*,CASE WHEN x.activity_type='study_worksheet' THEN (SELECT count(*) FROM assignment_targets t WHERE t.assignment_id=x.id AND t.organization_id=x.organization_id) END study_recipient_count,c.name campus_name,y.name academic_year_name,cl.name class_name,se.name section_name,su.name subject_name,u.display_name created_by_name,st.admission_number target_admission_number,trim(coalesce(st.first_name,'')||' '||coalesce(st.last_name,'')) target_student_name,(SELECT ar.resource_id FROM assignment_resources ar WHERE ar.assignment_id=x.id LIMIT 1) resource_id,(SELECT lr.title FROM assignment_resources ar JOIN learning_resources lr ON lr.id=ar.resource_id WHERE ar.assignment_id=x.id LIMIT 1) resource_title FROM assignments x JOIN campuses c ON c.id=x.campus_id JOIN academic_years y ON y.id=x.academic_year_id JOIN classes cl ON cl.id=x.class_id LEFT JOIN sections se ON se.id=x.section_id JOIN subjects su ON su.id=x.subject_id JOIN users u ON u.id=x.created_by LEFT JOIN students st ON st.id=x.target_student_id WHERE x.organization_id=?1 AND (?2='' OR x.campus_id=?2) AND x.kind=?3${scope} ORDER BY CASE x.status WHEN 'published' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,x.due_at DESC,x.created_at DESC LIMIT 300`,
    )
      .bind(...bindings)
      .all(),
    env.DB.prepare(
      "SELECT id,name,is_current FROM academic_years WHERE organization_id=?1 AND status='active' ORDER BY starts_on DESC",
    )
      .bind(auth.organizationId)
      .all(),
    restricted
      ? env.DB.prepare(
          "SELECT cl.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name ELSE g.name||' — '||cl.name END name,cl.campus_id,cl.academic_year_id FROM teacher_subject_assignments ta JOIN classes cl ON cl.id=ta.class_id AND cl.organization_id=ta.organization_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id WHERE ta.organization_id=?1 AND ta.staff_id=?2 AND ta.status='active' AND (?3='' OR ta.campus_id=?3) GROUP BY cl.id ORDER BY g.sort_order,cl.sort_order,cl.name",
        )
          .bind(auth.organizationId, staffId, campusId)
          .all()
      : env.DB.prepare(
          "SELECT cl.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name ELSE g.name||' — '||cl.name END name,cl.campus_id,cl.academic_year_id FROM classes cl LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id WHERE cl.organization_id=?1 AND cl.status='active' AND (?2='' OR cl.campus_id IS NULL OR cl.campus_id=?2) ORDER BY g.sort_order,cl.sort_order,cl.name",
        )
          .bind(auth.organizationId, campusId)
          .all(),
    restricted
      ? env.DB.prepare(
          "SELECT se.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name||' — '||se.name ELSE g.name||' — '||cl.name||' — '||se.name END name,se.class_id,se.campus_id FROM teacher_subject_assignments ta JOIN sections se ON se.class_id=ta.class_id AND se.organization_id=ta.organization_id AND (ta.section_id IS NULL OR ta.section_id=se.id) JOIN classes cl ON cl.id=se.class_id AND cl.organization_id=se.organization_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id WHERE ta.organization_id=?1 AND ta.staff_id=?2 AND ta.status='active' AND se.status='active' AND se.campus_id=ta.campus_id AND (?3='' OR ta.campus_id=?3) GROUP BY se.id ORDER BY g.sort_order,cl.sort_order,se.name",
        )
          .bind(auth.organizationId, staffId, campusId)
          .all()
      : env.DB.prepare(
          "SELECT se.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name||' — '||se.name ELSE g.name||' — '||cl.name||' — '||se.name END name,se.class_id,se.campus_id FROM sections se JOIN classes cl ON cl.id=se.class_id AND cl.organization_id=se.organization_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id WHERE se.organization_id=?1 AND se.status='active' AND (?2='' OR se.campus_id=?2) ORDER BY g.sort_order,cl.sort_order,se.name",
        )
          .bind(auth.organizationId, campusId)
          .all(),
    restricted
      ? env.DB.prepare(
          "SELECT DISTINCT su.id,su.name,su.code FROM teacher_subject_assignments ta JOIN subjects su ON su.id=ta.subject_id WHERE ta.organization_id=?1 AND ta.staff_id=?2 AND ta.status='active' AND (?3='' OR ta.campus_id=?3) ORDER BY su.name",
        )
          .bind(auth.organizationId, staffId, campusId)
          .all()
      : env.DB.prepare(
          "SELECT id,name,code FROM subjects WHERE organization_id=?1 AND status='active' AND (?2='' OR campus_id IS NULL OR campus_id=?2) ORDER BY name",
        )
          .bind(auth.organizationId, campusId)
          .all(),
    env.DB.prepare(
      "SELECT id,title name FROM learning_resources WHERE organization_id=?1 AND status='published' AND (?2='' OR campus_id IS NULL OR campus_id=?2) ORDER BY title",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    restricted
      ? env.DB.prepare(
          "SELECT DISTINCT s.id,trim(s.first_name||' '||coalesce(s.last_name,'')) name,s.admission_number,e.campus_id,e.academic_year_id,e.class_id,e.section_id FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id JOIN teacher_subject_assignments ta ON ta.organization_id=e.organization_id AND ta.staff_id=?2 AND ta.campus_id=e.campus_id AND ta.academic_year_id=e.academic_year_id AND ta.class_id=e.class_id AND (ta.section_id IS NULL OR ta.section_id=e.section_id) AND ta.status='active' WHERE s.organization_id=?1 AND s.enrollment_status='active' AND e.status='active' AND (?3='' OR e.campus_id=?3) ORDER BY name",
        )
          .bind(auth.organizationId, staffId, campusId)
          .all()
      : env.DB.prepare(
          "SELECT s.id,trim(s.first_name||' '||coalesce(s.last_name,'')) name,s.admission_number,e.campus_id,e.academic_year_id,e.class_id,e.section_id FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id WHERE s.organization_id=?1 AND s.enrollment_status='active' AND e.status='active' AND (?2='' OR e.campus_id=?2) ORDER BY name",
        )
          .bind(auth.organizationId, campusId)
          .all(),
    env.DB.prepare(
      "SELECT aa.id,aa.assignment_id,a.id asset_id,a.original_name,a.content_type,a.size_bytes FROM assignment_attachments aa JOIN storage_assets a ON a.id=aa.asset_id JOIN assignments x ON x.id=aa.assignment_id WHERE aa.organization_id=?1 AND x.organization_id=aa.organization_id AND x.kind=?2 AND (?3='' OR x.campus_id=?3) AND (?4='' OR EXISTS(SELECT 1 FROM teacher_subject_assignments ta WHERE ta.organization_id=x.organization_id AND ta.staff_id=?4 AND ta.campus_id=x.campus_id AND ta.academic_year_id=x.academic_year_id AND ta.class_id=x.class_id AND ta.subject_id=x.subject_id AND (ta.section_id IS NULL OR x.section_id IS NULL OR ta.section_id=x.section_id) AND ta.status='active')) ORDER BY aa.created_at",
    )
      .bind(auth.organizationId, kind, campusId, restricted ? staffId : "")
      .all(),
  ]);
  return Response.json(
    {
      kind,
      assignments: assignments.results,
      academicYears: years.results,
      classes: classes.results,
      sections: sections.results,
      subjects: subjects.results,
      resources: resources.results,
      students: students.results,
      attachments: attachments.results,
      campuses: auth.campuses.filter(campus => !campusId || campus.id === campusId),
      activeCampusId: auth.activeCampusId,
      canManage: auth.permissions.has("assignments.manage"),
      teacherScoped: restricted,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}

function values(body: Record<string, unknown>, auth: AuthzContext) {
  const campusId = clean(body.campusId, 80) || auth.activeCampusId || "",
    academicYearId = clean(body.academicYearId, 80),
    classId = clean(body.classId, 80),
    sectionId = clean(body.sectionId, 80) || null,
    subjectId = clean(body.subjectId, 80),
    kind = clean(body.kind, 20) === "homework" ? "homework" : "assignment",
    targetMode = clean(body.targetMode, 20) === "student" ? "student" : "class",
    targetStudentId =
      targetMode === "student" ? clean(body.targetStudentId, 80) || null : null,
    title = clean(body.title, 160),
    instructions = clean(body.instructions, 4000) || null,
    externalUrl = clean(body.externalUrl, 1000) || null,
    assignedOn = clean(body.assignedOn, 10),
    dueAt = body.dueAt ? Date.parse(String(body.dueAt)) : null,
    maxPoints = Number(body.maxPoints ?? 100),
    status = ["draft", "published", "closed"].includes(clean(body.status, 20))
      ? clean(body.status, 20)
      : "draft",
    resourceId = clean(body.resourceId, 80) || null;
  return {
    campusId,
    academicYearId,
    classId,
    sectionId,
    subjectId,
    kind,
    targetMode,
    targetStudentId,
    title,
    instructions,
    externalUrl,
    assignedOn,
    dueAt: Number.isFinite(dueAt) ? dueAt : null,
    maxPoints,
    status,
    resourceId,
  };
}

function validExternalUrl(value: string | null) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("assignments.manage");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to create assignments." },
      { status: 403 },
    );
  if (!(await enforceRateLimit(auth, "homework.assignment.create", 50, 300)))
    return Response.json(
      { error: "Too many changes. Try again shortly." },
      { status: 429 },
    );
  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!body)
    return Response.json(
      { error: "Enter the assignment details." },
      { status: 400 },
    );
  const v = values(body, auth);
  if (
    !v.title ||
    !v.campusId ||
    !v.academicYearId ||
    !v.classId ||
    !v.subjectId ||
    !validExternalUrl(v.externalUrl) ||
    !validDate.test(v.assignedOn) ||
    !(v.maxPoints > 0 && v.maxPoints <= 10000) ||
    !(await targetAllowed(
      auth,
      v.campusId,
      v.academicYearId,
      v.classId,
      v.sectionId,
      v.subjectId,
    )) ||
    !(await studentTargetAllowed(
      auth,
      v.targetStudentId,
      v.campusId,
      v.academicYearId,
      v.classId,
      v.sectionId,
    ))
  )
    return Response.json(
      {
        error:
          "Choose a valid class target, enrolled student (if applicable), subject, link, date and points.",
      },
      { status: 400 },
    );
  const id = crypto.randomUUID(),
    now = Date.now(),
    statements = [
      env.DB.prepare(
        "INSERT INTO assignments (id,organization_id,campus_id,academic_year_id,class_id,section_id,subject_id,kind,target_student_id,title,instructions,external_url,assigned_on,due_at,max_points,status,published_at,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18)",
      ).bind(
        id,
        auth.organizationId,
        v.campusId,
        v.academicYearId,
        v.classId,
        v.sectionId,
        v.subjectId,
        v.kind,
        v.targetStudentId,
        v.title,
        v.instructions,
        v.externalUrl,
        v.assignedOn,
        v.dueAt,
        v.maxPoints,
        v.status,
        v.status === "published" ? now : null,
        auth.userId,
      ),
    ];
  if (v.resourceId)
    statements.push(
      env.DB.prepare(
        "INSERT INTO assignment_resources (assignment_id,resource_id) SELECT ?1,id FROM learning_resources WHERE id=?2 AND organization_id=?3 AND status='published'",
      ).bind(id, v.resourceId, auth.organizationId),
    );
  statements.push(
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'assignment.create','assignment',?5,'success',?6)",
    ).bind(
      crypto.randomUUID(),
      auth.organizationId,
      v.campusId,
      auth.userId,
      id,
      safeMetadata({
        kind: v.kind,
        classId: v.classId,
        sectionId: v.sectionId,
        subjectId: v.subjectId,
        targetStudentId: v.targetStudentId,
      }),
    ),
  );
  await env.DB.batch(statements);
  return Response.json({ ok: true, id });
}

export async function PATCH(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("assignments.manage");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to update assignments." },
      { status: 403 },
    );
  const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    id = clean(body?.id, 80),
    action = clean(body?.action, 20);
  const row = id ? await ownedAssignment(auth, id) : null;
  if (!body || !row)
    return Response.json(
      { error: "Assignment not found or not assigned to you." },
      { status: 404 },
    );
  if (row.activity_type === "study_worksheet" && (action !== "status" || !["published","closed"].includes(String(body.status)))) return Response.json({error:"Issued worksheets retain their original recipients and content. Use Study to manage hand-ins and grades."},{status:409});
  if (action === "status") {
    const status = clean(body.status, 20);
    if (!["draft", "published", "closed"].includes(status))
      return Response.json(
        { error: "Choose a valid status." },
        { status: 400 },
      );
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE assignments SET status=?1,published_at=CASE WHEN ?1='published' THEN COALESCE(published_at,?2) ELSE published_at END,updated_at=?2 WHERE id=?3 AND organization_id=?4",
      ).bind(status, Date.now(), id, auth.organizationId),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,'assignment.status','assignment',?4,'success')",
      ).bind(crypto.randomUUID(), auth.organizationId, auth.userId, id),
    ]);
    return Response.json({ ok: true });
  }
  const v = values(body, auth);
  if (
    !v.title ||
    !v.campusId ||
    !v.academicYearId ||
    !v.classId ||
    !v.subjectId ||
    !validExternalUrl(v.externalUrl) ||
    !validDate.test(v.assignedOn) ||
    !(v.maxPoints > 0 && v.maxPoints <= 10000) ||
    !(await targetAllowed(
      auth,
      v.campusId,
      v.academicYearId,
      v.classId,
      v.sectionId,
      v.subjectId,
    )) ||
    !(await studentTargetAllowed(
      auth,
      v.targetStudentId,
      v.campusId,
      v.academicYearId,
      v.classId,
      v.sectionId,
    ))
  )
    return Response.json(
      {
        error:
          "Choose a valid assignment target and complete the required fields.",
      },
      { status: 400 },
    );
  const statements = [
    env.DB.prepare(
      "UPDATE assignments SET campus_id=?1,academic_year_id=?2,class_id=?3,section_id=?4,subject_id=?5,kind=?6,target_student_id=?7,title=?8,instructions=?9,external_url=?10,assigned_on=?11,due_at=?12,max_points=?13,status=?14,published_at=CASE WHEN ?14='published' THEN COALESCE(published_at,?15) ELSE published_at END,updated_at=?15 WHERE id=?16 AND organization_id=?17",
    ).bind(
      v.campusId,
      v.academicYearId,
      v.classId,
      v.sectionId,
      v.subjectId,
      v.kind,
      v.targetStudentId,
      v.title,
      v.instructions,
      v.externalUrl,
      v.assignedOn,
      v.dueAt,
      v.maxPoints,
      v.status,
      Date.now(),
      id,
      auth.organizationId,
    ),
    env.DB.prepare(
      "DELETE FROM assignment_resources WHERE assignment_id=?1",
    ).bind(id),
  ];
  if (v.resourceId)
    statements.push(
      env.DB.prepare(
        "INSERT INTO assignment_resources (assignment_id,resource_id) SELECT ?1,id FROM learning_resources WHERE id=?2 AND organization_id=?3 AND status='published'",
      ).bind(id, v.resourceId, auth.organizationId),
    );
  statements.push(
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'assignment.update','assignment',?5,'success')",
    ).bind(
      crypto.randomUUID(),
      auth.organizationId,
      v.campusId,
      auth.userId,
      id,
    ),
  );
  await env.DB.batch(statements);
  return Response.json({ ok: true, id });
}

export async function DELETE(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("assignments.manage"),
    id = clean(new URL(request.url).searchParams.get("id"), 80);
  const row = auth && id ? await ownedAssignment(auth,id) : null;
  if (row?.activity_type === "study_worksheet") return Response.json({error:"Close this assignment to preserve its student history."},{status:409});
  if (!auth || !row)
    return Response.json(
      { error: "Assignment not found or cannot be deleted by this account." },
      { status: 404 },
    );
  const files = await env.DB.prepare(
    "SELECT aa.asset_id,a.r2_key FROM assignment_attachments aa JOIN storage_assets a ON a.id=aa.asset_id WHERE aa.assignment_id=?1 AND aa.organization_id=?2",
  )
    .bind(id, auth.organizationId)
    .all<{ asset_id: string; r2_key: string }>();
  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM assignments WHERE id=?1 AND organization_id=?2",
    ).bind(id, auth.organizationId),
    ...files.results.map((file) =>
      env.DB.prepare(
        "DELETE FROM storage_assets WHERE id=?1 AND organization_id=?2",
      ).bind(file.asset_id, auth.organizationId),
    ),
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,'assignment.delete','assignment',?4,'success')",
    ).bind(crypto.randomUUID(), auth.organizationId, auth.userId, id),
  ]);
  await Promise.all(files.results.map((file) => env.BUCKET.delete(file.r2_key)));
  return Response.json({ ok: true });
}
