import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin } from "../../../../lib/security";
import {
  getStudentCampusDues,
  totalStudentCampusDues,
} from "../../../../lib/student-financial-clearance";

export const dynamic = "force-dynamic";

const clean = (value: unknown, length = 300) =>
  typeof value === "string" ? value.trim().slice(0, length) : "";

type Campus = { id: string; name: string };
type Count = { value: number };

export async function POST(request: Request) {
  const sameOrigin = requireSameOrigin(request);
  if (sameOrigin) return sameOrigin;
  const auth = await authorize("enrollments.manage");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to transfer students." },
      { status: 403 },
    );
  if (!(await enforceRateLimit(auth, "enrollment.bulk_transfer", 12, 300)))
    return Response.json(
      { error: "Bulk transfer limit reached. Please wait and try again." },
      { status: 429 },
    );

  const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    mode = clean(body?.mode, 20),
    sourceCampusId = clean(body?.sourceCampusId),
    destinationCampusId = clean(body?.destinationCampusId),
    academicYearId = clean(body?.academicYearId),
    classId = clean(body?.classId),
    sectionId = clean(body?.sectionId),
    effectiveOn = clean(body?.effectiveOn, 10),
    reason = clean(body?.reason),
    notes = clean(body?.notes, 1000);

  if (!body || !["preview", "commit"].includes(mode))
    return Response.json(
      { error: "Select a valid transfer action." },
      { status: 400 },
    );
  if (
    !sourceCampusId ||
    !destinationCampusId ||
    sourceCampusId === destinationCampusId
  )
    return Response.json(
      { error: "Select two different source and destination campuses." },
      { status: 400 },
    );
  if (!academicYearId || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveOn) || !reason)
    return Response.json(
      { error: "Select an academic year, effective date and transfer reason." },
      { status: 400 },
    );

  const sourceDenied = await requireCampusAccess(
    auth,
    sourceCampusId,
    "student.bulk_transfer.source",
  );
  if (sourceDenied) return sourceDenied;
  const destinationDenied = await requireCampusAccess(
    auth,
    destinationCampusId,
    "student.bulk_transfer.destination",
  );
  if (destinationDenied) return destinationDenied;

  const [sourceCampus, destinationCampus, academicYear] = await Promise.all([
    env.DB.prepare(
      "SELECT id,name FROM campuses WHERE id=?1 AND organization_id=?2 AND status='active'",
    )
      .bind(sourceCampusId, auth.organizationId)
      .first<Campus>(),
    env.DB.prepare(
      "SELECT id,name FROM campuses WHERE id=?1 AND organization_id=?2 AND status='active'",
    )
      .bind(destinationCampusId, auth.organizationId)
      .first<Campus>(),
    env.DB.prepare(
      "SELECT id FROM academic_years WHERE id=?1 AND organization_id=?2",
    )
      .bind(academicYearId, auth.organizationId)
      .first<{ id: string }>(),
  ]);
  if (!sourceCampus || !destinationCampus || !academicYear)
    return Response.json(
      { error: "The selected campus or academic year is unavailable." },
      { status: 400 },
    );

  if (classId) {
    const schoolClass = await env.DB.prepare(
      "SELECT id FROM classes WHERE id=?1 AND organization_id=?2 AND status='active' AND (campus_id IS NULL OR campus_id=?3)",
    )
      .bind(classId, auth.organizationId, destinationCampusId)
      .first();
    if (!schoolClass)
      return Response.json(
        { error: "Select a class available at the destination campus." },
        { status: 400 },
      );
  }
  if (sectionId) {
    if (!classId)
      return Response.json(
        { error: "Select a destination class before selecting a section." },
        { status: 400 },
      );
    const section = await env.DB.prepare(
      "SELECT id FROM sections WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND class_id=?4 AND status='active'",
    )
      .bind(sectionId, auth.organizationId, destinationCampusId, classId)
      .first();
    if (!section)
      return Response.json(
        { error: "Select a section available for the destination class." },
        { status: 400 },
      );
  }

  if (!classId) {
    const incompatible = await env.DB.prepare(
      `SELECT count(*) value
       FROM enrollments e
       JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id
       JOIN classes c ON c.id=e.class_id AND c.organization_id=e.organization_id
       WHERE e.organization_id=?1 AND e.academic_year_id=?2 AND e.campus_id=?3
         AND e.status='active' AND s.enrollment_status='active'
         AND c.campus_id IS NOT NULL AND c.campus_id<>?4`,
    )
      .bind(
        auth.organizationId,
        academicYearId,
        sourceCampusId,
        destinationCampusId,
      )
      .first<Count>();
    if (Number(incompatible?.value ?? 0) > 0)
      return Response.json(
        {
          error:
            "Some students use campus-specific classes. Select one destination class or transfer those classes separately.",
        },
        { status: 409 },
      );
  }

  const targetWhere = `e.organization_id=?1 AND e.academic_year_id=?2 AND e.campus_id=?3
    AND e.status='active' AND e.class_id IS NOT NULL AND s.enrollment_status='active'`;
  const [eligibleRow, classRows, eligibleStudents] = await Promise.all([
    env.DB.prepare(
      `SELECT count(*) value FROM enrollments e
       JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id
       WHERE ${targetWhere}`,
    )
      .bind(auth.organizationId, academicYearId, sourceCampusId)
      .first<Count>(),
    env.DB.prepare(
      `SELECT COALESCE(c.name,'Unassigned') class_name,count(*) students
       FROM enrollments e
       JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id
       LEFT JOIN classes c ON c.id=e.class_id
       WHERE ${targetWhere}
       GROUP BY e.class_id,c.name ORDER BY c.name`,
    )
      .bind(auth.organizationId, academicYearId, sourceCampusId)
      .all<{ class_name: string; students: number }>(),
    env.DB.prepare(
      `SELECT e.student_id FROM enrollments e
       JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id
       WHERE ${targetWhere}`,
    )
      .bind(auth.organizationId, academicYearId, sourceCampusId)
      .all<{ student_id: string }>(),
  ]);
  const dues = await getStudentCampusDues(
      auth.organizationId,
      sourceCampusId,
      eligibleStudents.results.map((row) => row.student_id),
    ),
    outstandingDues = totalStudentCampusDues(dues),
    eligible = Number(eligibleRow?.value ?? 0),
    preview = {
      eligible,
      financiallyCleared: eligible - dues.length,
      blockedByDues: dues.length,
      outstandingDues,
      duesStudents: dues.slice(0, 50),
      sourceCampusName: sourceCampus.name,
      destinationCampusName: destinationCampus.name,
      classSummary: classRows.results.map((row) => ({
        class_name: row.class_name,
        students: Number(row.students),
      })),
    };
  if (mode === "preview") return Response.json(preview);
  if (!eligible)
    return Response.json(
      { error: "No active, class-enrolled students match this transfer." },
      { status: 409 },
    );
  if (dues.length) {
    await env.DB.batch(
      dues.map((student) =>
        env.DB.prepare(
          `INSERT INTO audit_logs
           (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
           VALUES (?1,?2,?3,?4,'student.transfer.blocked_dues','student',?5,'denied',?6)`,
        ).bind(
          crypto.randomUUID(),
          auth.organizationId,
          sourceCampusId,
          auth.userId,
          student.studentId,
          JSON.stringify({
            destinationCampusId,
            outstanding: student.totalDue,
            openingBalance: student.openingBalance,
            invoiceBalance: student.invoiceBalance,
            openInvoices: student.openInvoices,
          }),
        ),
      ),
    );
    return Response.json(
      {
        error: `${dues.length} student${dues.length === 1 ? " has" : "s have"} outstanding dues of Rs. ${outstandingDues.toLocaleString("en-PK")}. Clear every balance in the current campus before transferring this group.`,
        financialClearance: preview,
      },
      { status: 409 },
    );
  }

  const statements = [
    env.DB.prepare(
      `INSERT INTO enrollment_events
       (id,organization_id,student_id,enrollment_id,event_type,from_campus_id,to_campus_id,from_class_id,to_class_id,effective_on,reason,notes,performed_by)
       SELECT lower(hex(randomblob(16))),e.organization_id,e.student_id,e.id,'transfer',e.campus_id,?4,e.class_id,COALESCE(?5,e.class_id),?6,?7,?8,?9
       FROM enrollments e
       JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id
       WHERE ${targetWhere}`,
    ).bind(
      auth.organizationId,
      academicYearId,
      sourceCampusId,
      destinationCampusId,
      classId || null,
      effectiveOn,
      reason,
      notes || null,
      auth.userId,
    ),
    env.DB.prepare(
      `INSERT INTO audit_logs
       (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
       SELECT lower(hex(randomblob(16))),e.organization_id,?4,?5,'student.enrollment.bulk_transfer','student',e.student_id,'success',
         json_object('sourceCampusId',?3,'destinationCampusId',?4,'academicYearId',?2,'effectiveOn',?6)
       FROM enrollments e
       JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id
       WHERE ${targetWhere}`,
    ).bind(
      auth.organizationId,
      academicYearId,
      sourceCampusId,
      destinationCampusId,
      auth.userId,
      effectiveOn,
    ),
    env.DB.prepare(
      `UPDATE students SET home_campus_id=?4,updated_at=unixepoch()*1000
       WHERE organization_id=?1 AND enrollment_status='active' AND id IN (
         SELECT e.student_id FROM enrollments e
         WHERE e.organization_id=?1 AND e.academic_year_id=?2 AND e.campus_id=?3
           AND e.status='active' AND e.class_id IS NOT NULL
       )`,
    ).bind(
      auth.organizationId,
      academicYearId,
      sourceCampusId,
      destinationCampusId,
    ),
    env.DB.prepare(
      `UPDATE enrollments
       SET campus_id=?4,class_id=COALESCE(?5,class_id),section_id=?6,updated_at=unixepoch()*1000
       WHERE organization_id=?1 AND academic_year_id=?2 AND campus_id=?3
         AND status='active' AND class_id IS NOT NULL
         AND student_id IN (SELECT id FROM students WHERE organization_id=?1 AND enrollment_status='active')`,
    ).bind(
      auth.organizationId,
      academicYearId,
      sourceCampusId,
      destinationCampusId,
      classId || null,
      sectionId || null,
    ),
  ];

  try {
    await env.DB.batch(statements);
    return Response.json({
      ok: true,
      transferred: eligible,
      sourceCampusName: sourceCampus.name,
      destinationCampusName: destinationCampus.name,
    });
  } catch {
    return Response.json(
      {
        error:
          "No students were transferred. The operation could not be completed safely.",
      },
      { status: 409 },
    );
  }
}
