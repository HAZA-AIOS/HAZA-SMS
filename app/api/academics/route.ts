import { env } from "cloudflare:workers";
import { authorize } from "../../../lib/authorization";
import { requireSameOrigin } from "../../../lib/security";

export const dynamic = "force-dynamic";
const clean = (v: unknown, n = 100) =>
  String(v ?? "")
    .trim()
    .slice(0, n);
const date = /^\d{4}-\d{2}-\d{2}$/;
async function owned(
  table:
    | "academic_years"
    | "academic_terms"
    | "campuses"
    | "grade_levels"
    | "classes"
    | "sections"
    | "subjects"
    | "curriculum_mappings",
  id: string,
  org: string,
) {
  return env.DB.prepare(
    `SELECT * FROM ${table} WHERE id=?1 AND organization_id=?2`,
  )
    .bind(id, org)
    .first<Record<string, unknown>>();
}
async function audit(
  org: string,
  user: string,
  action: string,
  type: string,
  id: string,
  campus: string | null = null,
) {
  await env.DB.prepare(
    "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,?5,?6,?7,'success')",
  )
    .bind(crypto.randomUUID(), org, campus, user, action, type, id)
    .run();
}

export async function GET() {
  const auth = await authorize("academics.view");
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  const campusScope = JSON.stringify(auth.activeCampusId ? [auth.activeCampusId] : [...auth.allowedCampusIds]);
  const [
    years,
    terms,
    grades,
    classes,
    sections,
    campuses,
    subjects,
    mappings,
  ] = await Promise.all([
    env.DB.prepare(
      "SELECT id,name,starts_on,ends_on,is_current,status FROM academic_years WHERE organization_id=?1 ORDER BY starts_on DESC",
    )
      .bind(auth.organizationId)
      .all(),
    env.DB.prepare(
      "SELECT t.*,y.name academic_year_name FROM academic_terms t JOIN academic_years y ON y.id=t.academic_year_id WHERE t.organization_id=?1 ORDER BY y.starts_on DESC,t.sort_order,t.starts_on",
    )
      .bind(auth.organizationId)
      .all(),
    env.DB.prepare(
      "SELECT g.*,p.name promotion_to_name FROM grade_levels g LEFT JOIN grade_levels p ON p.id=g.promotion_to_grade_id WHERE g.organization_id=?1 ORDER BY g.sort_order,g.name",
    )
      .bind(auth.organizationId)
      .all(),
    env.DB.prepare(
      "SELECT cl.*,c.name campus_name,y.name academic_year_name,g.name grade_name,(SELECT count(*) FROM sections s WHERE s.class_id=cl.id AND s.organization_id=cl.organization_id AND s.campus_id IN (SELECT value FROM json_each(?2)) AND s.status='active') section_count,(SELECT count(*) FROM enrollments e WHERE e.class_id=cl.id AND e.organization_id=cl.organization_id AND e.campus_id IN (SELECT value FROM json_each(?2)) AND e.status='active') student_count FROM classes cl LEFT JOIN campuses c ON c.id=cl.campus_id LEFT JOIN academic_years y ON y.id=cl.academic_year_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id WHERE cl.organization_id=?1 AND (cl.campus_id IS NULL OR cl.campus_id IN (SELECT value FROM json_each(?2))) ORDER BY cl.sort_order,cl.name",
    )
      .bind(auth.organizationId, campusScope)
      .all(),
    env.DB.prepare(
      "SELECT s.*,cl.name class_name,g.name grade_name,c.name campus_name,(SELECT count(*) FROM enrollments e WHERE e.section_id=s.id AND e.organization_id=s.organization_id AND e.campus_id=s.campus_id AND e.status='active') student_count FROM sections s JOIN classes cl ON cl.id=s.class_id AND cl.organization_id=s.organization_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id JOIN campuses c ON c.id=s.campus_id WHERE s.organization_id=?1 AND s.campus_id IN (SELECT value FROM json_each(?2)) ORDER BY g.sort_order,cl.sort_order,s.name",
    )
      .bind(auth.organizationId, campusScope)
      .all(),
    env.DB.prepare(
      "SELECT id,name,code,is_main FROM campuses WHERE organization_id=?1 AND id IN (SELECT value FROM json_each(?2)) AND status='active' ORDER BY is_main DESC,name",
    )
      .bind(auth.organizationId, campusScope)
      .all(),
    env.DB.prepare(
      "SELECT s.*,(SELECT count(*) FROM curriculum_mappings m WHERE m.subject_id=s.id AND m.organization_id=s.organization_id AND (m.campus_id IS NULL OR m.campus_id IN (SELECT value FROM json_each(?2))) AND m.status='active') mapping_count,(SELECT count(DISTINCT a.staff_id) FROM teacher_subject_assignments a WHERE a.subject_id=s.id AND a.organization_id=s.organization_id AND a.campus_id IN (SELECT value FROM json_each(?2)) AND a.status='active') teacher_count FROM subjects s WHERE s.organization_id=?1 AND (s.campus_id IS NULL OR s.campus_id IN (SELECT value FROM json_each(?2))) ORDER BY s.name",
    )
      .bind(auth.organizationId, campusScope)
      .all(),
    env.DB.prepare(
      "SELECT m.*,y.name academic_year_name,c.name campus_name,g.name grade_name,cl.name class_name,s.name subject_name,s.code subject_code,s.color FROM curriculum_mappings m JOIN academic_years y ON y.id=m.academic_year_id LEFT JOIN campuses c ON c.id=m.campus_id JOIN grade_levels g ON g.id=m.grade_level_id LEFT JOIN classes cl ON cl.id=m.class_id JOIN subjects s ON s.id=m.subject_id WHERE m.organization_id=?1 AND (coalesce(m.campus_id,cl.campus_id,s.campus_id) IS NULL OR coalesce(m.campus_id,cl.campus_id,s.campus_id) IN (SELECT value FROM json_each(?2))) ORDER BY y.starts_on DESC,g.sort_order,s.name",
    )
      .bind(auth.organizationId, campusScope)
      .all(),
  ]);
  return Response.json(
    {
      academicYears: years.results,
      terms: terms.results,
      grades: grades.results,
      classes: classes.results,
      sections: sections.results,
      campuses: campuses.results,
      subjects: subjects.results,
      curriculumMappings: mappings.results,
      canManage: auth.permissions.has("academics.manage"),
      canManageCurriculum: auth.permissions.has("curriculum.manage"),
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}

export async function POST(request: Request) {
  const same = requireSameOrigin(request);
  if (same) return same;
  const b = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    action = clean(b?.action, 30),
    curriculumAction = ["create_subject", "create_mapping"].includes(action),
    auth = await authorize(
      curriculumAction ? "curriculum.manage" : "academics.manage",
    );
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  const id = crypto.randomUUID();
  try {
    if (action === "create_term") {
      const yearId = clean(b?.academicYearId),
        name = clean(b?.name),
        code = clean(b?.code, 20).toUpperCase(),
        starts = clean(b?.startsOn, 10),
        ends = clean(b?.endsOn, 10),
        order = Math.max(0, Number(b?.sortOrder) || 0),
        year = await owned("academic_years", yearId, auth.organizationId);
      if (
        !year ||
        !name ||
        !code ||
        !date.test(starts) ||
        !date.test(ends) ||
        starts > ends ||
        starts < String(year.starts_on) ||
        ends > String(year.ends_on)
      )
        return Response.json(
          { error: "Enter valid term dates within the academic year." },
          { status: 400 },
        );
      await env.DB.prepare(
        "INSERT INTO academic_terms (id,organization_id,academic_year_id,name,code,starts_on,ends_on,sort_order) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
      )
        .bind(id, auth.organizationId, yearId, name, code, starts, ends, order)
        .run();
      await audit(
        auth.organizationId,
        auth.userId,
        "academic.term.create",
        "academic_term",
        id,
      );
    } else if (action === "create_grade") {
      const name = clean(b?.name),
        code = clean(b?.code, 20).toUpperCase(),
        stage = clean(b?.stage, 20),
        order = Math.max(0, Number(b?.sortOrder) || 0),
        promotion = clean(b?.promotionToGradeId) || null;
      if (
        !name ||
        !code ||
        !["early_years", "primary", "middle", "secondary"].includes(stage) ||
        (promotion &&
          !(await owned("grade_levels", promotion, auth.organizationId)))
      )
        return Response.json(
          { error: "Enter a valid grade level." },
          { status: 400 },
        );
      await env.DB.prepare(
        "INSERT INTO grade_levels (id,organization_id,name,code,stage,sort_order,promotion_to_grade_id) VALUES (?1,?2,?3,?4,?5,?6,?7)",
      )
        .bind(id, auth.organizationId, name, code, stage, order, promotion)
        .run();
      await audit(
        auth.organizationId,
        auth.userId,
        "academic.grade.create",
        "grade_level",
        id,
      );
    } else if (action === "create_class") {
      const name = clean(b?.name),
        code = clean(b?.code, 20).toUpperCase(),
        campusId = clean(b?.campusId) || null,
        yearId = clean(b?.academicYearId) || null,
        gradeId = clean(b?.gradeLevelId) || null,
        capacity = Math.max(0, Number(b?.capacity) || 0),
        order = Math.max(0, Number(b?.sortOrder) || 0);
      if (
        !name ||
        !code ||
        (campusId &&
          !(await owned("campuses", campusId, auth.organizationId))) ||
        (yearId &&
          !(await owned("academic_years", yearId, auth.organizationId))) ||
        (gradeId &&
          !(await owned("grade_levels", gradeId, auth.organizationId)))
      )
        return Response.json(
          { error: "Select valid school-owned academic values." },
          { status: 400 },
        );
      await env.DB.prepare(
        "INSERT INTO classes (id,organization_id,campus_id,name,code,sort_order,academic_year_id,grade_level_id,capacity) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
      )
        .bind(
          id,
          auth.organizationId,
          campusId,
          name,
          code,
          order,
          yearId,
          gradeId,
          capacity || null,
        )
        .run();
      await audit(
        auth.organizationId,
        auth.userId,
        "academic.class.create",
        "class",
        id,
        campusId,
      );
    } else if (action === "create_section") {
      const name = clean(b?.name),
        code = clean(b?.code, 20).toUpperCase(),
        classId = clean(b?.classId),
        campusId = clean(b?.campusId),
        capacity = Math.max(0, Number(b?.capacity) || 0),
        cl = await owned("classes", classId, auth.organizationId),
        campus = await owned("campuses", campusId, auth.organizationId);
      if (
        !name ||
        !code ||
        !cl ||
        !campus ||
        (cl.campus_id && cl.campus_id !== campusId)
      )
        return Response.json(
          { error: "Section campus must match its class." },
          { status: 400 },
        );
      await env.DB.prepare(
        "INSERT INTO sections (id,organization_id,campus_id,class_id,name,code,capacity) VALUES (?1,?2,?3,?4,?5,?6,?7)",
      )
        .bind(
          id,
          auth.organizationId,
          campusId,
          classId,
          name,
          code,
          capacity || null,
        )
        .run();
      await audit(
        auth.organizationId,
        auth.userId,
        "academic.section.create",
        "section",
        id,
        campusId,
      );
    } else if (action === "create_subject") {
      const name = clean(b?.name),
        code = clean(b?.code, 20).toUpperCase(),
        campusId = clean(b?.campusId) || null,
        type = clean(b?.subjectType, 20),
        department = clean(b?.department, 60) || null,
        description = clean(b?.description, 500) || null,
        periods = Math.max(
          1,
          Math.min(30, Number(b?.defaultWeeklyPeriods) || 5),
        ),
        color = clean(b?.color, 10) || "#7456de";
      if (
        !name ||
        !code ||
        ![
          "academic",
          "language",
          "religious",
          "activity",
          "technology",
        ].includes(type) ||
        !/^#[0-9a-fA-F]{6}$/.test(color) ||
        (campusId && !(await owned("campuses", campusId, auth.organizationId)))
      )
        return Response.json(
          { error: "Enter valid subject information." },
          { status: 400 },
        );
      await env.DB.prepare(
        "INSERT INTO subjects (id,organization_id,campus_id,name,code,subject_type,color,description,department,default_weekly_periods) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
      )
        .bind(
          id,
          auth.organizationId,
          campusId,
          name,
          code,
          type,
          color,
          description,
          department,
          periods,
        )
        .run();
      await audit(
        auth.organizationId,
        auth.userId,
        "curriculum.subject.create",
        "subject",
        id,
        campusId,
      );
    } else if (action === "create_mapping") {
      const yearId = clean(b?.academicYearId),
        campusId = clean(b?.campusId) || null,
        gradeId = clean(b?.gradeLevelId),
        classId = clean(b?.classId) || null,
        subjectId = clean(b?.subjectId),
        source = clean(b?.curriculumSource, 100) || null,
        reference = clean(b?.curriculumReference, 300) || null,
        periods = Math.max(1, Math.min(30, Number(b?.weeklyPeriods) || 5));
      const [year, grade, subject, schoolClass, campus] = await Promise.all([
        owned("academic_years", yearId, auth.organizationId),
        owned("grade_levels", gradeId, auth.organizationId),
        owned("subjects", subjectId, auth.organizationId),
        classId ? owned("classes", classId, auth.organizationId) : null,
        campusId ? owned("campuses", campusId, auth.organizationId) : null,
      ]);
      if (
        !year ||
        !grade ||
        !subject ||
        (classId && !schoolClass) ||
        (campusId && !campus) ||
        (schoolClass &&
          schoolClass.grade_level_id &&
          schoolClass.grade_level_id !== gradeId) ||
        (schoolClass &&
          campusId &&
          schoolClass.campus_id &&
          schoolClass.campus_id !== campusId)
      )
        return Response.json(
          { error: "Select a valid school-owned curriculum scope." },
          { status: 400 },
        );
      await env.DB.prepare(
        "INSERT INTO curriculum_mappings (id,organization_id,academic_year_id,campus_id,grade_level_id,class_id,subject_id,curriculum_source,curriculum_reference,weekly_periods,is_compulsory,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
      )
        .bind(
          id,
          auth.organizationId,
          yearId,
          campusId,
          gradeId,
          classId,
          subjectId,
          source,
          reference,
          periods,
          b?.isCompulsory ? 1 : 0,
          auth.userId,
        )
        .run();
      await audit(
        auth.organizationId,
        auth.userId,
        "curriculum.mapping.create",
        "curriculum_mapping",
        id,
        campusId,
      );
    } else
      return Response.json({ error: "Unsupported action." }, { status: 400 });
    return Response.json({ ok: true, id });
  } catch (e) {
    return Response.json(
      {
        error:
          e instanceof Error && e.message.includes("UNIQUE")
            ? "That code already exists in this scope."
            : "Unable to save academic structure.",
      },
      { status: 400 },
    );
  }
}

export async function PATCH(request: Request) {
  const same = requireSameOrigin(request);
  if (same) return same;
  const b = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    action = clean(b?.action, 30),
    id = clean(b?.id),
    entity = clean(b?.entity, 20),
    status = clean(b?.status, 12);
  const targetEntity = entity || action.replace("update_", ""),
    curriculumAction = ["subject", "mapping"].includes(targetEntity),
    auth = await authorize(
      curriculumAction ? "curriculum.manage" : "academics.manage",
    );
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  const map = {
      term: ["academic_terms", "academic_term"],
      grade: ["grade_levels", "grade_level"],
      class: ["classes", "class"],
      section: ["sections", "section"],
      subject: ["subjects", "subject"],
      mapping: ["curriculum_mappings", "curriculum_mapping"],
    } as const,
    item = map[targetEntity as keyof typeof map];
  if (!item || !id)
    return Response.json({ error: "Invalid record request." }, { status: 400 });
  const current = await owned(item[0], id, auth.organizationId);
  if (!current)
    return Response.json({ error: "Record not found." }, { status: 404 });

  try {
    if (action.startsWith("update_")) {
      if (targetEntity === "term") {
        const yearId = clean(b?.academicYearId),
          name = clean(b?.name),
          code = clean(b?.code, 20).toUpperCase(),
          starts = clean(b?.startsOn, 10),
          ends = clean(b?.endsOn, 10),
          order = Math.max(0, Number(b?.sortOrder) || 0),
          year = await owned("academic_years", yearId, auth.organizationId);
        if (!year || !name || !code || !date.test(starts) || !date.test(ends) || starts > ends || starts < String(year.starts_on) || ends > String(year.ends_on))
          return Response.json({ error: "Enter valid term dates within the academic year." }, { status: 400 });
        await env.DB.prepare("UPDATE academic_terms SET academic_year_id=?1,name=?2,code=?3,starts_on=?4,ends_on=?5,sort_order=?6,updated_at=unixepoch()*1000 WHERE id=?7 AND organization_id=?8")
          .bind(yearId, name, code, starts, ends, order, id, auth.organizationId).run();
      } else if (targetEntity === "grade") {
        const name = clean(b?.name), code = clean(b?.code, 20).toUpperCase(), stage = clean(b?.stage, 20), order = Math.max(0, Number(b?.sortOrder) || 0), promotion = clean(b?.promotionToGradeId) || null;
        if (!name || !code || !["early_years", "primary", "middle", "secondary"].includes(stage) || promotion === id || (promotion && !(await owned("grade_levels", promotion, auth.organizationId))))
          return Response.json({ error: "Enter a valid grade level and promotion path." }, { status: 400 });
        await env.DB.prepare("UPDATE grade_levels SET name=?1,code=?2,stage=?3,sort_order=?4,promotion_to_grade_id=?5,updated_at=unixepoch()*1000 WHERE id=?6 AND organization_id=?7")
          .bind(name, code, stage, order, promotion, id, auth.organizationId).run();
      } else if (targetEntity === "class") {
        const name = clean(b?.name), code = clean(b?.code, 20).toUpperCase(), campusId = clean(b?.campusId) || null, yearId = clean(b?.academicYearId) || null, gradeId = clean(b?.gradeLevelId) || null, capacity = Math.max(0, Number(b?.capacity) || 0), order = Math.max(0, Number(b?.sortOrder) || 0);
        if (!name || !code || (campusId && !(await owned("campuses", campusId, auth.organizationId))) || (yearId && !(await owned("academic_years", yearId, auth.organizationId))) || (gradeId && !(await owned("grade_levels", gradeId, auth.organizationId))))
          return Response.json({ error: "Select valid school-owned academic values." }, { status: 400 });
        const mismatchedSections = campusId ? await env.DB.prepare("SELECT count(*) count FROM sections WHERE organization_id=?1 AND class_id=?2 AND campus_id<>?3 AND status='active'").bind(auth.organizationId, id, campusId).first<{count:number}>() : null;
        if (Number(mismatchedSections?.count || 0) > 0)
          return Response.json({ error: "Move or archive the class sections before changing its campus." }, { status: 409 });
        await env.DB.prepare("UPDATE classes SET name=?1,code=?2,campus_id=?3,academic_year_id=?4,grade_level_id=?5,capacity=?6,sort_order=?7,updated_at=unixepoch()*1000 WHERE id=?8 AND organization_id=?9")
          .bind(name, code, campusId, yearId, gradeId, capacity || null, order, id, auth.organizationId).run();
      } else if (targetEntity === "section") {
        const name = clean(b?.name), code = clean(b?.code, 20).toUpperCase(), classId = clean(b?.classId), campusId = clean(b?.campusId), capacity = Math.max(0, Number(b?.capacity) || 0), schoolClass = await owned("classes", classId, auth.organizationId), campus = await owned("campuses", campusId, auth.organizationId);
        if (!name || !code || !schoolClass || !campus || (schoolClass.campus_id && schoolClass.campus_id !== campusId))
          return Response.json({ error: "Section campus must match its class." }, { status: 400 });
        await env.DB.prepare("UPDATE sections SET class_id=?1,campus_id=?2,name=?3,code=?4,capacity=?5,updated_at=unixepoch()*1000 WHERE id=?6 AND organization_id=?7")
          .bind(classId, campusId, name, code, capacity || null, id, auth.organizationId).run();
      } else if (targetEntity === "subject") {
        const name = clean(b?.name), code = clean(b?.code, 20).toUpperCase(), campusId = clean(b?.campusId) || null, type = clean(b?.subjectType, 20), department = clean(b?.department, 60) || null, description = clean(b?.description, 500) || null, periods = Math.max(1, Math.min(30, Number(b?.defaultWeeklyPeriods) || 5)), color = clean(b?.color, 10) || "#7456de";
        if (!name || !code || !["academic", "language", "religious", "activity", "technology"].includes(type) || !/^#[0-9a-fA-F]{6}$/.test(color) || (campusId && !(await owned("campuses", campusId, auth.organizationId))))
          return Response.json({ error: "Enter valid subject information." }, { status: 400 });
        await env.DB.prepare("UPDATE subjects SET campus_id=?1,name=?2,code=?3,subject_type=?4,color=?5,description=?6,department=?7,default_weekly_periods=?8,updated_at=unixepoch()*1000 WHERE id=?9 AND organization_id=?10")
          .bind(campusId, name, code, type, color, description, department, periods, id, auth.organizationId).run();
      } else if (targetEntity === "mapping") {
        const yearId = clean(b?.academicYearId), campusId = clean(b?.campusId) || null, gradeId = clean(b?.gradeLevelId), classId = clean(b?.classId) || null, subjectId = clean(b?.subjectId), source = clean(b?.curriculumSource, 100) || null, reference = clean(b?.curriculumReference, 300) || null, periods = Math.max(1, Math.min(30, Number(b?.weeklyPeriods) || 5));
        const [year, grade, subject, schoolClass, campus] = await Promise.all([owned("academic_years", yearId, auth.organizationId), owned("grade_levels", gradeId, auth.organizationId), owned("subjects", subjectId, auth.organizationId), classId ? owned("classes", classId, auth.organizationId) : null, campusId ? owned("campuses", campusId, auth.organizationId) : null]);
        if (!year || !grade || !subject || (classId && !schoolClass) || (campusId && !campus) || (schoolClass?.grade_level_id && schoolClass.grade_level_id !== gradeId) || (schoolClass?.campus_id && campusId && schoolClass.campus_id !== campusId))
          return Response.json({ error: "Select a valid school-owned curriculum scope." }, { status: 400 });
        await env.DB.prepare("UPDATE curriculum_mappings SET academic_year_id=?1,campus_id=?2,grade_level_id=?3,class_id=?4,subject_id=?5,curriculum_source=?6,curriculum_reference=?7,weekly_periods=?8,is_compulsory=?9,updated_at=unixepoch()*1000 WHERE id=?10 AND organization_id=?11")
          .bind(yearId, campusId, gradeId, classId, subjectId, source, reference, periods, b?.isCompulsory ? 1 : 0, id, auth.organizationId).run();
      }
      await audit(auth.organizationId, auth.userId, `${curriculumAction ? "curriculum" : "academic"}.${targetEntity}.update`, item[1], id, clean(current.campus_id) || null);
      return Response.json({ ok: true });
    }

    if (!["active", "archived"].includes(status))
      return Response.json({ error: "Invalid status update." }, { status: 400 });
    if (status === "archived") {
      const dependencyQueries: Partial<Record<keyof typeof map, string>> = {
        term: "SELECT count(*) count FROM assessments WHERE organization_id=?1 AND term_id=?2 AND status<>'archived'",
        grade: "SELECT (SELECT count(*) FROM classes WHERE organization_id=?1 AND grade_level_id=?2 AND status='active')+(SELECT count(*) FROM curriculum_mappings WHERE organization_id=?1 AND grade_level_id=?2 AND status='active') count",
        class: "SELECT (SELECT count(*) FROM enrollments WHERE organization_id=?1 AND class_id=?2 AND status='active')+(SELECT count(*) FROM teacher_subject_assignments WHERE organization_id=?1 AND class_id=?2 AND status='active') count",
        section: "SELECT (SELECT count(*) FROM enrollments WHERE organization_id=?1 AND section_id=?2 AND status='active')+(SELECT count(*) FROM teacher_subject_assignments WHERE organization_id=?1 AND section_id=?2 AND status='active') count",
        subject: "SELECT (SELECT count(*) FROM curriculum_mappings WHERE organization_id=?1 AND subject_id=?2 AND status='active')+(SELECT count(*) FROM teacher_subject_assignments WHERE organization_id=?1 AND subject_id=?2 AND status='active') count",
      };
      const dependencyQuery = dependencyQueries[targetEntity as keyof typeof map];
      if (dependencyQuery) {
        const dependency = await env.DB.prepare(dependencyQuery).bind(auth.organizationId, id).first<{count:number}>();
        if (Number(dependency?.count || 0) > 0)
          return Response.json({ error: "This record is still in use. Archive or reassign its active linked records first." }, { status: 409 });
      }
    }
    await env.DB.prepare(`UPDATE ${item[0]} SET status=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3`)
      .bind(status, id, auth.organizationId).run();
    await audit(auth.organizationId, auth.userId, `${curriculumAction ? "curriculum" : "academic"}.${targetEntity}.${status === "archived" ? "archive" : "restore"}`, item[1], id, clean(current.campus_id) || null);
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error && e.message.includes("UNIQUE") ? "That code already exists in this scope." : "Unable to update academic structure." }, { status: 400 });
  }
}
