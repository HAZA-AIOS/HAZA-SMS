import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin } from "../../../../lib/security";
import {
  getStudentCampusDues,
  totalStudentCampusDues,
  type StudentCampusDue,
} from "../../../../lib/student-financial-clearance";

export const dynamic = "force-dynamic";

const clean = (value: unknown, length = 300) =>
  typeof value === "string" ? value.trim().slice(0, length) : "";
const placeholders = (values: unknown[]) => values.map(() => "?").join(",");

type Student = { id: string; home_campus_id: string };
type ExistingEnrollment = { student_id: string };

export async function POST(request: Request) {
  const sameOrigin = requireSameOrigin(request);
  if (sameOrigin) return sameOrigin;
  const auth = await authorize("enrollments.manage");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to enrol students." },
      { status: 403 },
    );
  if (!(await enforceRateLimit(auth, "enrollment.bulk_place", 15, 300)))
    return Response.json(
      { error: "Bulk enrollment limit reached. Please wait and try again." },
      { status: 429 },
    );

  const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    rawIds = Array.isArray(body?.studentIds) ? body.studentIds : [],
    studentIds = Array.from(
      new Set(rawIds.map((value) => clean(value, 80)).filter(Boolean)),
    ),
    academicYearId = clean(body?.academicYearId, 80),
    campusId = clean(body?.campusId, 80),
    classId = clean(body?.classId, 80),
    sectionId = clean(body?.sectionId, 80),
    effectiveOn = clean(body?.effectiveOn, 10),
    reason = clean(body?.reason),
    notes = clean(body?.notes, 1000);

  if (!body || !studentIds.length || studentIds.length > 400)
    return Response.json(
      { error: "Select between 1 and 400 students." },
      { status: 400 },
    );
  if (
    !academicYearId ||
    !campusId ||
    !classId ||
    !reason ||
    !/^\d{4}-\d{2}-\d{2}$/.test(effectiveOn)
  )
    return Response.json(
      { error: "Select an academic year, campus, class and effective date." },
      { status: 400 },
    );

  const targetDenied = await requireCampusAccess(
    auth,
    campusId,
    "student.bulk_enrollment.target",
  );
  if (targetDenied) return targetDenied;

  const [year, campus, schoolClass, selected] = await Promise.all([
    env.DB.prepare(
      "SELECT id FROM academic_years WHERE id=?1 AND organization_id=?2",
    )
      .bind(academicYearId, auth.organizationId)
      .first(),
    env.DB.prepare(
      "SELECT id,name FROM campuses WHERE id=?1 AND organization_id=?2 AND status='active'",
    )
      .bind(campusId, auth.organizationId)
      .first<{ id: string; name: string }>(),
    env.DB.prepare(
      `SELECT cl.id,cl.name,g.name grade_level_name
       FROM classes cl LEFT JOIN grade_levels g ON g.id=cl.grade_level_id
       WHERE cl.id=?1 AND cl.organization_id=?2 AND cl.status='active'
         AND (cl.campus_id IS NULL OR cl.campus_id=?3)`,
    )
      .bind(classId, auth.organizationId, campusId)
      .first<{ id: string; name: string; grade_level_name: string | null }>(),
    env.DB.prepare(
      `SELECT id,home_campus_id FROM students
       WHERE organization_id=? AND enrollment_status<>'archived'
         AND id IN (${placeholders(studentIds)})`,
    )
      .bind(auth.organizationId, ...studentIds)
      .all<Student>(),
  ]);
  if (!year || !campus || !schoolClass)
    return Response.json(
      { error: "The selected academic year, campus or class is unavailable." },
      { status: 400 },
    );
  if (selected.results.length !== studentIds.length)
    return Response.json(
      { error: "One or more selected students are unavailable or archived." },
      { status: 409 },
    );
  for (const sourceCampusId of new Set(
    selected.results.map((student) => student.home_campus_id),
  )) {
    const denied = await requireCampusAccess(
      auth,
      sourceCampusId,
      "student.bulk_enrollment.source",
    );
    if (denied) return denied;
  }
  const transferDues: StudentCampusDue[] = [];
  for (const sourceCampusId of new Set(
    selected.results.map((student) => student.home_campus_id),
  )) {
    if (sourceCampusId === campusId) continue;
    transferDues.push(
      ...(await getStudentCampusDues(
        auth.organizationId,
        sourceCampusId,
        selected.results
          .filter((student) => student.home_campus_id === sourceCampusId)
          .map((student) => student.id),
      )),
    );
  }
  if (transferDues.length) {
    const outstanding = totalStudentCampusDues(transferDues);
    await env.DB.batch(
      transferDues.map((student) =>
        env.DB.prepare(
          `INSERT INTO audit_logs
           (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
           SELECT ?1,organization_id,home_campus_id,?2,'student.transfer.blocked_dues','student',id,'denied',?3
           FROM students WHERE id=?4 AND organization_id=?5`,
        ).bind(
          crypto.randomUUID(),
          auth.userId,
          JSON.stringify({
            destinationCampusId: campusId,
            outstanding: student.totalDue,
            openingBalance: student.openingBalance,
            invoiceBalance: student.invoiceBalance,
            openInvoices: student.openInvoices,
          }),
          student.studentId,
          auth.organizationId,
        ),
      ),
    );
    return Response.json(
      {
        error: `${transferDues.length} selected student${transferDues.length === 1 ? " has" : "s have"} outstanding dues of Rs. ${outstanding.toLocaleString("en-PK")} in the current campus. Clear all balances before changing campus.`,
        financialClearance: {
          cleared: false,
          blockedByDues: transferDues.length,
          outstanding,
          students: transferDues.slice(0, 50),
        },
      },
      { status: 409 },
    );
  }
  let sectionName: string | null = null;
  if (sectionId) {
    const section = await env.DB.prepare(
      "SELECT name FROM sections WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND class_id=?4 AND status='active'",
    )
      .bind(sectionId, auth.organizationId, campusId, classId)
      .first<{ name: string }>();
    if (!section)
      return Response.json(
        { error: "Select a valid section for the chosen class." },
        { status: 400 },
      );
    sectionName = section.name;
  }

  const existing = await env.DB.prepare(
    `SELECT student_id FROM enrollments
     WHERE organization_id=? AND academic_year_id=?
       AND student_id IN (${placeholders(studentIds)})`,
  )
    .bind(auth.organizationId, academicYearId, ...studentIds)
    .all<ExistingEnrollment>();
  const existingIds = existing.results.map((row) => row.student_id),
    existingSet = new Set(existingIds),
    missingIds = studentIds.filter((id) => !existingSet.has(id)),
    statements = [];

  if (existingIds.length) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO enrollment_events
         (id,organization_id,student_id,enrollment_id,event_type,from_campus_id,to_campus_id,from_class_id,to_class_id,effective_on,reason,notes,performed_by)
         SELECT lower(hex(randomblob(16))),e.organization_id,e.student_id,e.id,'place',e.campus_id,?,e.class_id,?,?,?,?,?
         FROM enrollments e WHERE e.organization_id=? AND e.academic_year_id=?
           AND e.student_id IN (${placeholders(existingIds)})`,
      ).bind(
        campusId,
        classId,
        effectiveOn,
        reason,
        notes || null,
        auth.userId,
        auth.organizationId,
        academicYearId,
        ...existingIds,
      ),
    );
  }
  statements.push(
    env.DB.prepare(
      `UPDATE enrollments SET status='completed',ended_on=?,updated_at=unixepoch()*1000
       WHERE organization_id=? AND academic_year_id<>? AND status='active'
         AND student_id IN (${placeholders(studentIds)})`,
    ).bind(effectiveOn, auth.organizationId, academicYearId, ...studentIds),
  );
  if (existingIds.length) {
    statements.push(
      env.DB.prepare(
        `UPDATE enrollments SET campus_id=?,class_id=?,section_id=?,status='active',
           ended_on=NULL,enrolled_on=COALESCE(enrolled_on,?),updated_at=unixepoch()*1000
         WHERE organization_id=? AND academic_year_id=?
           AND student_id IN (${placeholders(existingIds)})`,
      ).bind(
        campusId,
        classId,
        sectionId || null,
        effectiveOn,
        auth.organizationId,
        academicYearId,
        ...existingIds,
      ),
    );
  }
  if (missingIds.length) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO enrollments
         (id,organization_id,student_id,academic_year_id,campus_id,class_id,section_id,status,enrolled_on)
         SELECT lower(hex(randomblob(16))),s.organization_id,s.id,?,?,?,?,'active',?
         FROM students s WHERE s.organization_id=?
           AND s.id IN (${placeholders(missingIds)})`,
      ).bind(
        academicYearId,
        campusId,
        classId,
        sectionId || null,
        effectiveOn,
        auth.organizationId,
        ...missingIds,
      ),
      env.DB.prepare(
        `INSERT INTO enrollment_events
         (id,organization_id,student_id,enrollment_id,event_type,to_campus_id,to_class_id,effective_on,reason,notes,performed_by)
         SELECT lower(hex(randomblob(16))),e.organization_id,e.student_id,e.id,'place',?,?,?,?,?,?
         FROM enrollments e WHERE e.organization_id=? AND e.academic_year_id=?
           AND e.student_id IN (${placeholders(missingIds)})`,
      ).bind(
        campusId,
        classId,
        effectiveOn,
        reason,
        notes || null,
        auth.userId,
        auth.organizationId,
        academicYearId,
        ...missingIds,
      ),
    );
  }
  statements.push(
    env.DB.prepare(
      `UPDATE students SET home_campus_id=?,enrollment_status='active',updated_at=unixepoch()*1000
       WHERE organization_id=? AND id IN (${placeholders(studentIds)})`,
    ).bind(campusId, auth.organizationId, ...studentIds),
    env.DB.prepare(
      `INSERT INTO audit_logs
       (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
       SELECT lower(hex(randomblob(16))),s.organization_id,?,?,'student.enrollment.bulk_place','student',s.id,'success',
         json_object('academicYearId',?,'classId',?,'sectionId',?,'effectiveOn',?)
       FROM students s WHERE s.organization_id=?
         AND s.id IN (${placeholders(studentIds)})`,
    ).bind(
      campusId,
      auth.userId,
      academicYearId,
      classId,
      sectionId || null,
      effectiveOn,
      auth.organizationId,
      ...studentIds,
    ),
  );

  try {
    await env.DB.batch(statements);
    return Response.json({
      ok: true,
      enrolled: studentIds.length,
      classLabel: schoolClass.grade_level_name
        ? `${schoolClass.grade_level_name} — ${schoolClass.name}`
        : schoolClass.name,
      campusName: campus.name,
      sectionName,
    });
  } catch {
    return Response.json(
      {
        error:
          "Bulk enrollment could not be completed. No partial placement was saved.",
      },
      { status: 409 },
    );
  }
}
