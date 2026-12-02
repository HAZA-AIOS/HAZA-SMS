import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin, safeMetadata } from "../../../../lib/security";

export const dynamic = "force-dynamic";

type StudentNumber = {
  id: string;
  home_campus_id: string;
  admission_number: string;
  first_name: string;
  last_name: string | null;
  enrollment_status: string;
  campus_name: string;
};

const legacyNumber = /^TMS-([0-9]+)$/i;

export async function POST(request: Request) {
  const sameOrigin = requireSameOrigin(request);
  if (sameOrigin) return sameOrigin;
  const auth = await authorize("students.edit");
  if (!auth) return Response.json({ error: "You do not have permission to correct student numbers." }, { status: 403 });
  if (!(await enforceRateLimit(auth, "student.admission_number.normalize", 3, 300)))
    return Response.json({ error: "Student number correction limit reached. Try again later." }, { status: 429 });

  const body = await request.json().catch(() => null) as { mode?: unknown } | null;
  const mode = typeof body?.mode === "string" ? body.mode : "";
  if (!body || !["preview", "commit"].includes(mode))
    return Response.json({ error: "Choose preview or apply for the student number correction." }, { status: 400 });

  const all = await env.DB.prepare(
    "SELECT s.id,s.home_campus_id,s.admission_number,s.first_name,s.last_name,s.enrollment_status,c.name campus_name FROM students s JOIN campuses c ON c.id=s.home_campus_id AND c.organization_id=s.organization_id WHERE s.organization_id=?1 ORDER BY s.admission_number COLLATE NOCASE",
  ).bind(auth.organizationId).all<StudentNumber>();
  const students = all.results;
  const candidates = students.flatMap((student) => {
    const match = legacyNumber.exec(student.admission_number.trim());
    return match && student.campus_name === "Main Campus" ? [{ ...student, target: `TMS-MAIN-${match[1]}` }] : [];
  });
  const currentNumbers = new Set(students.map((student) => student.admission_number.trim().toUpperCase()));
  const candidateTargets = new Set<string>();
  const collisions = candidates.filter((student) => {
    const target = student.target.toUpperCase();
    const duplicate = candidateTargets.has(target) || currentNumbers.has(target);
    candidateTargets.add(target);
    return duplicate;
  });
  if (candidates.length > 400)
    return Response.json({ error: "More than 400 legacy numbers were found. Correct them in smaller reviewed batches." }, { status: 409 });

  for (const campusId of new Set(candidates.map((student) => student.home_campus_id))) {
    const denied = await requireCampusAccess(auth, campusId, "student.admission_number.normalize");
    if (denied) return denied;
  }

  const preview = {
    candidateCount: candidates.length,
    collisionCount: collisions.length,
    collisions: collisions.map((student) => ({
      name: `${student.first_name} ${student.last_name ?? ""}`.trim(),
      current: student.admission_number,
      target: student.target,
    })),
    examples: candidates.slice(0, 8).map((student) => ({
      name: `${student.first_name} ${student.last_name ?? ""}`.trim(),
      current: student.admission_number,
      target: student.target,
      status: student.enrollment_status,
    })),
  };
  if (mode === "preview")
    return Response.json(preview, { headers: { "cache-control": "private, no-store" } });
  if (collisions.length)
    return Response.json({ ...preview, error: "No numbers were changed because one or more target numbers are already in use." }, { status: 409 });
  if (!candidates.length)
    return Response.json({ corrected: 0, message: "All student admission numbers already use the TMS-MAIN format." });

  const statements = candidates.flatMap((student) => [
    env.DB.prepare(
      "UPDATE students SET admission_number=?1,previous_admission_number=coalesce(nullif(previous_admission_number,''),?2),updated_at=unixepoch()*1000 WHERE id=?3 AND organization_id=?4 AND admission_number=?2",
    ).bind(student.target, student.admission_number, student.id, auth.organizationId),
    env.DB.prepare(
      "UPDATE migration_staging_rows SET data_json=json_set(data_json,'$.source_admission_number',coalesce(json_extract(data_json,'$.source_admission_number'),json_extract(data_json,'$.admission_number')),'$.admission_number',?1),source_key=CASE WHEN upper(source_key)=upper(?2) THEN ?1 ELSE source_key END WHERE batch_id IN (SELECT id FROM migration_batches WHERE organization_id=?3) AND upper(json_extract(data_json,'$.admission_number'))=upper(?2)",
    ).bind(student.target, student.admission_number, auth.organizationId),
    env.DB.prepare(
      "INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,'student.admission_number.update','student',?5,'success',?6)",
    ).bind(
      crypto.randomUUID(),
      auth.organizationId,
      student.home_campus_id,
      auth.userId,
      student.id,
      safeMetadata({ previous: student.admission_number, current: student.target, method: "bulk_prefix_normalization" }),
    ),
  ]);
  try {
    await env.DB.batch(statements);
  } catch {
    return Response.json({ error: "No student numbers were changed. The correction could not be committed safely." }, { status: 409 });
  }
  return Response.json({ corrected: candidates.length }, { headers: { "cache-control": "private, no-store" } });
}
