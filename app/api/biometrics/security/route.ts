import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import { requireSameOrigin, safeMetadata } from "../../../../lib/security";
import { biometricSecurityRules } from "../../../../lib/biometric-security";
export const dynamic = "force-dynamic";
const clean = (value: unknown, length = 120) =>
  String(value ?? "")
    .trim()
    .slice(0, length);
export async function GET(request: Request) {
  const auth = await authorize("staff_attendance.manage");
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  const campusId = auth.activeCampusId || clean(new URL(request.url).searchParams.get("campusId"), 80),
    denied = await requireCampusAccess(
      auth,
      campusId,
      "biometric.security.view",
    );
  if (denied) return denied;
  const settings = await biometricSecurityRules(auth.organizationId, campusId);
  const [devices, incidents, staffExpiry, studentExpiry] = await Promise.all([
    env.DB.prepare(
      "SELECT d.id,d.name,d.status,coalesce(s.failed_attempts,0) failed_attempts,s.locked_until,s.last_failure_at FROM biometric_devices d LEFT JOIN biometric_device_security s ON s.device_id=d.id AND s.organization_id=d.organization_id WHERE d.organization_id=?1 AND d.campus_id=?2 ORDER BY d.name",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT i.id,i.incident_type,i.severity,i.details,i.status,i.created_at,i.resolved_at,d.name device_name FROM biometric_security_incidents i LEFT JOIN biometric_devices d ON d.id=i.device_id WHERE i.organization_id=?1 AND i.campus_id=?2 ORDER BY CASE i.status WHEN 'open' THEN 0 ELSE 1 END,i.created_at DESC LIMIT 100",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT count(*) count FROM biometric_face_templates WHERE organization_id=?1 AND campus_id=?2 AND consent_recorded_at < unixepoch()*1000-(?3*86400000)",
    )
      .bind(auth.organizationId, campusId, settings.template_retention_days)
      .first(),
    env.DB.prepare(
      "SELECT count(*) count FROM biometric_student_templates WHERE organization_id=?1 AND campus_id=?2 AND consent_recorded_at < unixepoch()*1000-(?3*86400000)",
    )
      .bind(auth.organizationId, campusId, settings.template_retention_days)
      .first(),
  ]);
  return Response.json(
    {
      settings,
      devices: devices.results,
      incidents: incidents.results,
      retention: {
        expiredStaff: Number((staffExpiry as { count?: number })?.count || 0),
        expiredStudents: Number(
          (studentExpiry as { count?: number })?.count || 0,
        ),
      },
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("staff_attendance.manage");
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    campusId = clean(body?.campusId, 80),
    denied = await requireCampusAccess(
      auth,
      campusId,
      "biometric.security.manage",
    );
  if (denied) return denied;
  if(auth.activeCampusId && campusId!==auth.activeCampusId)return Response.json({error:"Choose the selected campus."},{status:403});
  const max = Math.max(3, Math.min(10, Number(body?.maxFailedAttempts) || 5)),
    lockout = Math.max(5, Math.min(120, Number(body?.lockoutMinutes) || 15)),
    ttl = Math.max(30, Math.min(120, Number(body?.challengeTtlSeconds) || 60)),
    retention = Math.max(
      90,
      Math.min(3650, Number(body?.templateRetentionDays) || 730),
    ),
    review = Math.max(
      0.5,
      Math.min(0.95, Number(body?.reviewConfidenceThreshold) || 0.62),
    );
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO biometric_security_settings (id,organization_id,campus_id,max_failed_attempts,lockout_minutes,challenge_ttl_seconds,template_retention_days,review_confidence_threshold,updated_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9) ON CONFLICT(organization_id,campus_id) DO UPDATE SET max_failed_attempts=excluded.max_failed_attempts,lockout_minutes=excluded.lockout_minutes,challenge_ttl_seconds=excluded.challenge_ttl_seconds,template_retention_days=excluded.template_retention_days,review_confidence_threshold=excluded.review_confidence_threshold,updated_by=excluded.updated_by,updated_at=unixepoch()*1000",
    ).bind(
      crypto.randomUUID(),
      auth.organizationId,
      campusId,
      max,
      lockout,
      ttl,
      retention,
      review,
      auth.userId,
    ),
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'biometric.security.settings','campus',?3,'success',?5)",
    ).bind(
      crypto.randomUUID(),
      auth.organizationId,
      campusId,
      auth.userId,
      safeMetadata({ max, lockout, ttl, retention, review }),
    ),
  ]);
  return Response.json({
    ok: true,
    message: "Campus biometric security controls updated.",
  });
}
export async function PATCH(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("staff_attendance.manage");
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    type = clean(body?.type, 30),
    id = clean(body?.id, 80);
  if (
    !id ||
    !["unlock_device", "resolve_incident", "purge_expired"].includes(type)
  )
    return Response.json(
      { error: "Invalid security recovery action." },
      { status: 400 },
    );
  let campusId = "";
  if (type === "unlock_device") {
    const device = await env.DB.prepare(
      "SELECT campus_id FROM biometric_devices WHERE id=?1 AND organization_id=?2",
    )
      .bind(id, auth.organizationId)
      .first<{ campus_id: string }>();
    if (!device)
      return Response.json({ error: "Device not found." }, { status: 404 });
    campusId = device.campus_id;
    if (!auth.attendanceDeviceAdminCampuses?.has(campusId)) return Response.json({error:"Only a campus administrator can unlock this device."},{status:403});
    if(auth.activeCampusId && campusId!==auth.activeCampusId)return Response.json({error:"Choose the selected campus."},{status:403});
    const denied = await requireCampusAccess(
      auth,
      campusId,
      "biometric.security.recover",
    );
    if (denied) return denied;
    await env.DB.prepare(
      "UPDATE biometric_device_security SET failed_attempts=0,locked_until=NULL,updated_at=unixepoch()*1000 WHERE device_id=?1 AND organization_id=?2",
    )
      .bind(id, auth.organizationId)
      .run();
  } else if (type === "resolve_incident") {
    const incident = await env.DB.prepare(
      "SELECT campus_id FROM biometric_security_incidents WHERE id=?1 AND organization_id=?2",
    )
      .bind(id, auth.organizationId)
      .first<{ campus_id: string }>();
    if (!incident)
      return Response.json({ error: "Incident not found." }, { status: 404 });
    campusId = incident.campus_id;
    if(auth.activeCampusId && campusId!==auth.activeCampusId)return Response.json({error:"Choose the selected campus."},{status:403});
    const denied = await requireCampusAccess(
      auth,
      campusId,
      "biometric.security.recover",
    );
    if (denied) return denied;
    await env.DB.prepare(
      "UPDATE biometric_security_incidents SET status='resolved',resolved_by=?1,resolved_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3",
    )
      .bind(auth.userId, id, auth.organizationId)
      .run();
  } else {
    campusId = id;
    if(auth.activeCampusId && campusId!==auth.activeCampusId)return Response.json({error:"Choose the selected campus."},{status:403});
    const denied = await requireCampusAccess(
      auth,
      campusId,
      "biometric.security.recover",
    );
    if (denied) return denied;
    const rules = await biometricSecurityRules(auth.organizationId, campusId),
      cutoff = Date.now() - rules.template_retention_days * 86400000;
    await env.DB.batch([
      env.DB.prepare(
        "DELETE FROM biometric_face_templates WHERE organization_id=?1 AND campus_id=?2 AND consent_recorded_at<?3",
      ).bind(auth.organizationId, campusId, cutoff),
      env.DB.prepare(
        "DELETE FROM biometric_student_templates WHERE organization_id=?1 AND campus_id=?2 AND consent_recorded_at<?3",
      ).bind(auth.organizationId, campusId, cutoff),
    ]);
  }
  await env.DB.prepare(
    "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,'biometric_security',?6,'success',?7)",
  )
    .bind(
      crypto.randomUUID(),
      auth.organizationId,
      campusId,
      auth.userId,
      `biometric.security.${type}`,
      id,
      safeMetadata({ type }),
    )
    .run();
  return Response.json({
    ok: true,
    message:
      type === "unlock_device"
        ? "Device lockout cleared."
        : type === "resolve_incident"
          ? "Security incident resolved."
          : "Expired biometric descriptors securely purged.",
  });
}
