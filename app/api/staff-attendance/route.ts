import {readGeofence} from "../../../lib/attendance-geofence";
import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../lib/authorization";
import { requireSameOrigin } from "../../../lib/security";
export const dynamic = "force-dynamic";
const date = /^\d{4}-\d{2}-\d{2}$/,
  time = /^([01]\d|2[0-3]):[0-5]\d$/,
  statuses = new Set([
    "present",
    "absent",
    "late",
    "leave",
    "half_day",
    "official_duty",
  ]);
const clean = (v: unknown, n = 500) =>
  String(v ?? "")
    .trim()
    .slice(0, n);
const minutes = (a: string, b: string) => {
  if (!a || !b) return null;
  const [ah, am] = a.split(":").map(Number),
    [bh, bm] = b.split(":").map(Number);
  return Math.max(0, bh * 60 + bm - ah * 60 - am);
};
export async function GET(request: Request) {
  const auth = await authorize("staff_attendance.view");
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  const personal = Boolean(auth.personalStaff || auth.linkedStaffId && !auth.organizationWide);
  const registered = personal ? await env.DB.prepare("SELECT campus_id FROM staff WHERE id=?1 AND organization_id=?2 AND status='active'").bind(auth.linkedStaffId || "__unlinked_staff__",auth.organizationId).first<{campus_id:string}>() : null;
  const u = new URL(request.url),
    day = u.searchParams.get("date") || new Date().toISOString().slice(0, 10),
    campus = personal ? registered?.campus_id || "__unlinked_campus__" : auth.activeCampusId || (auth.organizationWide ? u.searchParams.get("campusId") || "" : "__unlinked_campus__"),
    month = u.searchParams.get("month") || day.slice(0, 7),
    campusSql = campus ? " AND s.campus_id=?3" : "",
    selfPosition = campus ? 4 : 3,
    selfSql = auth.linkedStaffId ? ` AND s.id=?${selfPosition}` : "";
  if (!personal && campus && !auth.organizationWide) {
    const denied = await requireCampusAccess(auth, campus, "staff_attendance.view");
    if (denied) return denied;
  }
  const bind = (sql: string) =>
    env.DB.prepare(sql).bind(
      auth.organizationId,
      day,
      ...(campus ? [campus] : []),
      ...(auth.linkedStaffId ? [auth.linkedStaffId] : []),
    );
  const [roster, summary, monthly, corrections, campuses] = await Promise.all([
    bind(
      `SELECT s.id staff_id,s.employee_number,s.first_name,s.last_name,s.designation,s.department,s.campus_id,c.name campus_name,a.id attendance_id,a.status,a.check_in,a.check_out,a.late_minutes,a.worked_minutes,a.notes FROM staff s JOIN campuses c ON c.id=s.campus_id LEFT JOIN staff_attendance a ON a.staff_id=s.id AND a.organization_id=s.organization_id AND a.attendance_date=?2 WHERE s.organization_id=?1 AND s.status='active'${campusSql}${selfSql} ORDER BY c.name,s.first_name,s.last_name`,
    ).all(),
    bind(
      `SELECT count(*) total,sum(CASE WHEN a.status='present' THEN 1 ELSE 0 END) present,sum(CASE WHEN a.status='absent' THEN 1 ELSE 0 END) absent,sum(CASE WHEN a.status='late' THEN 1 ELSE 0 END) late,sum(CASE WHEN a.status='leave' THEN 1 ELSE 0 END) on_leave FROM staff s LEFT JOIN staff_attendance a ON a.staff_id=s.id AND a.organization_id=s.organization_id AND a.attendance_date=?2 WHERE s.organization_id=?1 AND s.status='active'${campusSql}${selfSql}`,
    ).first(),
    env.DB.prepare(
      `SELECT s.id staff_id,s.employee_number,s.first_name,s.last_name,s.designation,count(a.id) marked,sum(CASE WHEN a.status='present' THEN 1 ELSE 0 END) present,sum(CASE WHEN a.status='absent' THEN 1 ELSE 0 END) absent,sum(CASE WHEN a.status='late' THEN 1 ELSE 0 END) late,sum(CASE WHEN a.status='leave' THEN 1 ELSE 0 END) on_leave,sum(a.late_minutes) late_minutes FROM staff s LEFT JOIN staff_attendance a ON a.staff_id=s.id AND a.organization_id=s.organization_id AND substr(a.attendance_date,1,7)=?2 WHERE s.organization_id=?1 AND s.status='active'${campusSql}${selfSql} GROUP BY s.id ORDER BY s.first_name`,
    )
      .bind(auth.organizationId, month, ...(campus ? [campus] : []), ...(auth.linkedStaffId ? [auth.linkedStaffId] : []))
      .all(),
    env.DB.prepare(
      `SELECT x.*,s.employee_number,s.first_name,s.last_name,a.attendance_date FROM staff_attendance_corrections x JOIN staff s ON s.id=x.staff_id JOIN staff_attendance a ON a.id=x.attendance_id WHERE x.organization_id=?1 AND (?2='' OR x.staff_id=?2) AND (?3='' OR s.campus_id=?3) ORDER BY CASE x.status WHEN 'pending' THEN 0 ELSE 1 END,x.created_at DESC LIMIT 50`,
    )
      .bind(auth.organizationId, auth.linkedStaffId || "", personal ? campus : auth.activeCampusId || (auth.organizationWide ? "" : "__unlinked_campus__"))
      .all(),
    env.DB.prepare(
      "SELECT c.id,c.name FROM campuses c WHERE c.organization_id=?1 AND c.status='active' AND (?2='' OR EXISTS (SELECT 1 FROM staff s WHERE s.id=?2 AND s.campus_id=c.id)) AND (?3='' OR c.id=?3) ORDER BY c.is_main DESC,c.name",
    )
      .bind(auth.organizationId, auth.linkedStaffId || "", campus)
      .all(),
  ]);
  return Response.json(
    {
      date: day,
      month,
      roster: roster.results,
      summary,
      campusId: campus,
      monthly: monthly.results,
      corrections: corrections.results,
      campuses: campuses.results,
      selfService: Boolean(auth.personalStaff||auth.linkedStaffId&&!auth.organizationWide),
      canManage: !auth.personalStaff&&auth.permissions.has("staff_attendance.manage"),
      canCorrect: !auth.personalStaff && auth.permissions.has("staff_attendance.correct"),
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
    action = clean(b?.action, 30);
  if (action === "self_record") {
    const auth = await authorize("staff_attendance.view");
    if (!auth || !auth.personalStaff || !auth.linkedStaffId)
      return Response.json({error:"Personal staff attendance access is required."},{status:403});
    if (b?.staffId && clean(b.staffId,80) !== auth.linkedStaffId)
      return Response.json({error:"You can record only your own attendance."},{status:403});
    const day = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
    if (b?.date && clean(b.date,10) !== day)
      return Response.json({error:"You can record attendance only for today."},{status:400});
    const staff = await env.DB.prepare("SELECT id,campus_id FROM staff WHERE id=?1 AND organization_id=?2 AND status='active'").bind(auth.linkedStaffId,auth.organizationId).first<{id:string;campus_id:string}>();
    if (!staff) return Response.json({error:"Your linked staff profile is unavailable. Contact the office."},{status:403});
    if((await readGeofence(env.DB,auth.organizationId,staff.campus_id)).mode==='enforce')return Response.json({error:'Campus location enforcement is enabled. Use your registered face-attendance device; contact the office for exceptions.'},{status:403});
    const checkIn=clean(b?.checkIn,5),checkOut=clean(b?.checkOut,5);
    if (!time.test(checkIn) || (checkOut && (!time.test(checkOut) || checkOut < checkIn)))
      return Response.json({error:"Enter a valid check-in time and a check-out time at or after check-in."},{status:400});
    const existing=await env.DB.prepare("SELECT id,status,check_in,check_out FROM staff_attendance WHERE organization_id=?1 AND staff_id=?2 AND attendance_date=?3").bind(auth.organizationId,staff.id,day).first<{id:string;status:string;check_in:string|null;check_out:string|null}>();
    if (!existing?.check_in && checkOut) return Response.json({error:"Save check-in first, then save check-out separately."},{status:400});
    if (existing && ((existing.check_in && existing.check_in !== checkIn) || (existing.check_out && existing.check_out !== checkOut) || !['present','late'].includes(existing.status)))
      return Response.json({error:"Saved attendance cannot be changed. Contact the school office for corrections."},{status:409});
    if (existing && (existing.check_out || "") === checkOut && existing.check_in === checkIn) return Response.json({ok:true,message:"Attendance already saved."});
    const late=checkIn > "09:00" ? minutes("09:00",checkIn) || 0 : 0;
    const saved=await env.DB.batch([
      env.DB.prepare("INSERT INTO staff_attendance(id,organization_id,campus_id,staff_id,attendance_date,status,check_in,check_out,late_minutes,worked_minutes,recorded_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11) ON CONFLICT(organization_id,staff_id,attendance_date) DO UPDATE SET check_in=excluded.check_in,check_out=excluded.check_out,worked_minutes=excluded.worked_minutes,updated_at=unixepoch()*1000 WHERE staff_attendance.check_out IS NULL AND staff_attendance.check_in=excluded.check_in AND staff_attendance.status IN ('present','late')").bind(crypto.randomUUID(),auth.organizationId,staff.campus_id,staff.id,day,late ? "late":"present",checkIn,checkOut || null,late,checkOut ? minutes(checkIn,checkOut):null,auth.userId),
      env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) SELECT ?1,?2,?3,?4,'staff.attendance.self_record','staff',?5,'success' WHERE changes()>0").bind(crypto.randomUUID(),auth.organizationId,staff.campus_id,auth.userId,staff.id),
    ]);
    if (!saved[0].meta.changes) return Response.json({error:"Attendance was already recorded. Refresh to see the saved entry; contact the office for corrections."},{status:409});
    return Response.json({ok:true,message:checkOut ? "Check-out saved." : "Check-in saved."});
  }
  if (action === "request_correction") {
    const auth = await authorize("staff_attendance.correct");
    if (!auth || auth.personalStaff)
      return Response.json({ error: "Contact the school office for attendance corrections." }, { status: 403 });
    const attendanceId = clean(b?.attendanceId, 80),
      status = clean(b?.status, 30),
      reason = clean(b?.reason);
    if (!attendanceId || !statuses.has(status) || !reason)
      return Response.json(
        { error: "Choose the corrected status and provide a reason." },
        { status: 400 },
      );
    const row = await env.DB.prepare(
      "SELECT id,staff_id,campus_id FROM staff_attendance WHERE id=?1 AND organization_id=?2 AND (?3='' OR staff_id=?3)",
    )
      .bind(attendanceId, auth.organizationId, auth.linkedStaffId || "")
      .first<{ id: string; staff_id: string; campus_id:string }>();
    if (!row)
      return Response.json(
        { error: "Attendance record not found." },
        { status: 404 },
      );
    const scopeDenied = await requireCampusAccess(auth, row.campus_id, "staff_attendance.correct");
    if (scopeDenied) return scopeDenied;
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO staff_attendance_corrections (id,organization_id,attendance_id,staff_id,requested_status,requested_check_in,requested_check_out,reason,requested_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
      ).bind(
        id,
        auth.organizationId,
        row.id,
        row.staff_id,
        status,
        clean(b?.checkIn, 5) || null,
        clean(b?.checkOut, 5) || null,
        reason,
        auth.userId,
      ),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,'staff.attendance.correction.request','attendance_correction',?4,'success')",
      ).bind(crypto.randomUUID(), auth.organizationId, auth.userId, id),
    ]);
    return Response.json({ ok: true, id });
  }
  const auth = await authorize("staff_attendance.manage");
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  const day = clean(b?.date, 10),
    entries = Array.isArray(b?.entries)
      ? (b.entries as Record<string, unknown>[])
      : [];
  if (!date.test(day) || !entries.length || entries.length > 300)
    return Response.json(
      { error: "Choose a valid date and attendance entries." },
      { status: 400 },
    );
  const ids = [...new Set(entries.map((v) => clean(v.staffId, 80)))],
    staff = (
      await env.DB.prepare(
        `SELECT id,campus_id FROM staff WHERE organization_id=?1 AND status='active' AND id IN (${ids.map((_, i) => `?${i + 2}`).join(",") || "NULL"})`,
      )
        .bind(auth.organizationId, ...ids)
        .all<{ id: string; campus_id: string }>()
    ).results,
    map = new Map(staff.map((v) => [v.id, v.campus_id]));
  if (map.size !== ids.length)
    return Response.json(
      { error: "One or more staff records are outside your school." },
      { status: 400 },
    );
  if(!auth.organizationWide && staff.some(s=>!auth.allowedCampusIds.has(s.campus_id)))return Response.json({error:"Campus access denied."},{status:403});
  const statements = [];
  for (const e of entries) {
    const staffId = clean(e.staffId, 80),
      status = clean(e.status, 30),
      checkIn = clean(e.checkIn, 5),
      checkOut = clean(e.checkOut, 5);
    if (
      !statuses.has(status) ||
      (checkIn && !time.test(checkIn)) ||
      (checkOut && !time.test(checkOut))
    )
      return Response.json(
        { error: "An attendance row contains an invalid status or time." },
        { status: 400 },
      );
    const id = crypto.randomUUID(),
      late =
        status === "late" && checkIn
          ? Math.max(0, minutes("09:00", checkIn) ?? 0)
          : 0;
    if((await readGeofence(env.DB,auth.organizationId,map.get(staffId)!)).mode==='enforce'){
      const reason=clean(b?.exceptionReason,500);
      if(reason.length<10)return Response.json({error:'Enter an office exception reason of at least 10 characters for a campus with location enforcement.'},{status:400});
      statements.push(env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,'attendance.office_exception','staff',?5,'success',?6)").bind(crypto.randomUUID(),auth.organizationId,map.get(staffId),auth.userId,staffId,JSON.stringify({reason,date:day})));
    }
    statements.push(
      env.DB.prepare(
        "INSERT INTO staff_attendance (id,organization_id,campus_id,staff_id,attendance_date,status,check_in,check_out,late_minutes,worked_minutes,notes,recorded_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12) ON CONFLICT(organization_id,staff_id,attendance_date) DO UPDATE SET status=excluded.status,check_in=excluded.check_in,check_out=excluded.check_out,late_minutes=excluded.late_minutes,worked_minutes=excluded.worked_minutes,notes=excluded.notes,recorded_by=excluded.recorded_by,updated_at=unixepoch()*1000",
      ).bind(
        id,
        auth.organizationId,
        map.get(staffId),
        staffId,
        day,
        status,
        checkIn || null,
        checkOut || null,
        late,
        minutes(checkIn, checkOut),
        clean(e.notes, 300) || null,
        auth.userId,
      ),
    );
  }
  statements.push(
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,outcome,metadata_json) VALUES (?1,?2,?3,'staff.attendance.bulk_save','staff_attendance','success',?4)",
    ).bind(
      crypto.randomUUID(),
      auth.organizationId,
      auth.userId,
      JSON.stringify({ date: day, count: entries.length }),
    ),
  );
  await env.DB.batch(statements);
  return Response.json({ ok: true, count: entries.length });
}
export async function PATCH(request: Request) {
  const same = requireSameOrigin(request);
  if (same) return same;
  const auth = await authorize("staff_attendance.manage");
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  const b = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    id = clean(b?.id, 80),
    decision = clean(b?.decision, 20);
  if (!["approved", "rejected"].includes(decision))
    return Response.json(
      { error: "Choose approve or reject." },
      { status: 400 },
    );
  const correction = await env.DB.prepare(
    "SELECT * FROM staff_attendance_corrections WHERE id=?1 AND organization_id=?2 AND status='pending'",
  )
    .bind(id, auth.organizationId)
    .first<Record<string, unknown>>();
  if (!correction)
    return Response.json(
      { error: "Pending correction not found." },
      { status: 404 },
    );
  const staffCampus=await env.DB.prepare("SELECT campus_id FROM staff WHERE organization_id=?1 AND id=?2").bind(auth.organizationId,correction.staff_id).first<{campus_id:string}>();
  const scopeDenied=await requireCampusAccess(auth,staffCampus?.campus_id,"staff_attendance.manage");
  if(scopeDenied)return scopeDenied;
  const statements = [
    env.DB.prepare(
      "UPDATE staff_attendance_corrections SET status=?1,reviewed_by=?2,reviewed_at=unixepoch()*1000,review_notes=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5",
    ).bind(
      decision,
      auth.userId,
      clean(b?.notes, 400) || null,
      id,
      auth.organizationId,
    ),
  ];
  if (decision === "approved")
    statements.push(
      env.DB.prepare(
        "UPDATE staff_attendance SET status=?1,check_in=?2,check_out=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5",
      ).bind(
        correction.requested_status,
        correction.requested_check_in,
        correction.requested_check_out,
        correction.attendance_id,
        auth.organizationId,
      ),
    );
  statements.push(
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'attendance_correction',?5,'success')",
    ).bind(
      crypto.randomUUID(),
      auth.organizationId,
      auth.userId,
      `staff.attendance.correction.${decision}`,
      id,
    ),
  );
  await env.DB.batch(statements);
  return Response.json({ ok: true });
}
