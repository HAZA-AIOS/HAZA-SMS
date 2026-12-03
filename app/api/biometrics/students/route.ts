import { activeStudentDeviceSql, authenticateStudentAttendanceDevice, getStudentAttendanceDevice, replaceStudentAttendanceDevice } from "../../../../lib/student-attendance-device";
import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import {
  decryptDescriptor,
  encryptDescriptor,
} from "../../../../lib/biometric-crypto";
import {
  issueLivenessChallenge,
  verifyLivenessChallenge,
} from "../../../../lib/biometric-liveness";
import {
  assertBiometricDeviceAvailable,
  biometricSecurityRules,
  consumeLivenessChallenge,
  recordBiometricFailure,
  recordBiometricSuccess,
  storeLivenessChallenge,
} from "../../../../lib/biometric-security";
import {
  enforceRateLimit,
  requireSameOrigin,
  safeMetadata,
} from "../../../../lib/security";

export const dynamic = "force-dynamic";
const clean = (value: unknown, length = 160) =>
  String(value ?? "")
    .trim()
    .slice(0, length);
const validDescriptor = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.length === 128 &&
  value.every((item) => Number.isFinite(item) && item >= -2 && item <= 2);
const distance = (a: number[], b: number[]) =>
  Math.sqrt(a.reduce((sum, value, index) => sum + (value - b[index]) ** 2, 0));
const timeMinutes = (value: string) =>
  Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
const pakistanNow = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Karachi",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date()),
    part = (type: string) =>
      parts.find((item) => item.type === type)?.value || "";
  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    time: `${part("hour")}:${part("minute")}`,
  };
};

export async function GET(request: Request) {
  const auth = await authorize("student_attendance.view");
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  const campusId = auth.activeCampusId || clean(new URL(request.url).searchParams.get("campusId"),80);
  const collective = !campusId && auth.organizationWide;
  if (!collective) {
    const denied = await requireCampusAccess(auth,campusId,"student.biometric.view");
    if (denied) return denied;
  }
  const scope = JSON.stringify(collective ? [...auth.allowedCampusIds] : [campusId]);
  const campus = collective ? {id:"",name:"All campuses"} : await env.DB.prepare(
    "SELECT id,name FROM campuses WHERE id=?1 AND organization_id=?2 AND status='active'",
  ).bind(campusId,auth.organizationId).first<{id:string;name:string}>();
  if (!campus)
    return Response.json(
      { error: "Choose an accessible active campus." },
      { status: 404 },
    );
  const [students, templates, events, current, kiosk, settings] = await Promise.all([
    env.DB.prepare(
      "SELECT s.id,s.admission_number,(SELECT name FROM campuses WHERE id=e.campus_id) campus_name,s.first_name,s.last_name,e.class_id,e.section_id,e.id enrollment_id,cl.name class_name,se.name section_name,g.id guardian_id,g.first_name||' '||coalesce(g.last_name,'') guardian_name FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id AND e.campus_id IN (SELECT value FROM json_each(?2)) AND e.status='active' JOIN academic_years ay ON ay.id=e.academic_year_id AND ay.is_current=1 JOIN classes cl ON cl.id=e.class_id LEFT JOIN sections se ON se.id=e.section_id LEFT JOIN student_guardians sg ON sg.student_id=s.id AND (sg.is_primary=1 OR sg.legal_guardian=1) LEFT JOIN guardians g ON g.id=sg.guardian_id AND g.status='active' WHERE s.organization_id=?1 AND s.enrollment_status='active' GROUP BY s.id ORDER BY cl.name,se.name,s.first_name,s.last_name",
    )
      .bind(auth.organizationId, scope)
      .all(),
    env.DB.prepare(
      "SELECT t.id,t.student_id,t.status,t.consent_recorded_at,s.first_name||' '||coalesce(s.last_name,'') student_name,g.first_name||' '||coalesce(g.last_name,'') guardian_name FROM biometric_student_templates t JOIN students s ON s.id=t.student_id JOIN guardians g ON g.id=t.guardian_id WHERE t.organization_id=?1 AND t.campus_id IN (SELECT value FROM json_each(?2)) ORDER BY s.first_name",
    )
      .bind(auth.organizationId, scope)
      .all(),
    env.DB.prepare(
      "SELECT e.id,e.outcome,e.attendance_status,e.confidence,e.reason,e.created_at,s.first_name||' '||coalesce(s.last_name,'') student_name,d.name device_name,cl.name class_name,se.name section_name FROM biometric_student_scan_events e LEFT JOIN students s ON s.id=e.student_id LEFT JOIN enrollments en ON en.id=e.enrollment_id LEFT JOIN classes cl ON cl.id=en.class_id LEFT JOIN sections se ON se.id=en.section_id LEFT JOIN biometric_devices d ON d.id=e.device_id WHERE e.organization_id=?1 AND e.campus_id IN (SELECT value FROM json_each(?2)) ORDER BY e.created_at DESC LIMIT 60",
    )
      .bind(auth.organizationId, scope)
      .all(),
    collective ? null : authenticateStudentAttendanceDevice(env.DB, request, auth.organizationId, campusId),
    getStudentAttendanceDevice(env.DB, auth.organizationId),
    env.DB.prepare(
      "SELECT shift_start,late_grace_minutes,duplicate_window_seconds,match_threshold FROM biometric_campus_settings WHERE organization_id=?1 AND campus_id=?2",
    )
      .bind(auth.organizationId, campusId)
      .first(),
  ]);
  return Response.json(
    {
      campus,
      collective,
      students: students.results,
      templates: templates.results,
      events: events.results,
      device: current && current.id === kiosk?.id ? { name:kiosk.name, status:kiosk.status } : null,
      kiosk: kiosk && (collective || kiosk.campus_id === campusId)
        ? { id:kiosk.id, name:kiosk.name, campus:kiosk.campus_name, status:kiosk.status } : auth.organizationWide && kiosk && auth.attendanceDeviceAdminCampuses?.has(campusId) ? {id:kiosk.id,name:"Student attendance device",campus:"Another campus",status:kiosk.status} : null,
      canManageDevice: auth.organizationWide && auth.attendanceDeviceAdminCampuses?.has(campusId) === true,
      settings: settings || {
        shift_start: "09:00",
        late_grace_minutes: 0,
        duplicate_window_seconds: 120,
        match_threshold: 0.52,
      },
      modelReady: Boolean(env.BIOMETRIC_ENCRYPTION_KEY),
      canManage: !collective && auth.permissions.has("student_attendance.manage"),
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("student_attendance.manage");
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  if (!(await enforceRateLimit(auth, "student.biometric.change", 100, 300)))
    return Response.json(
      { error: "Biometric request limit reached." },
      { status: 429 },
    );
  if (!env.BIOMETRIC_ENCRYPTION_KEY)
    return Response.json(
      { error: "Biometric encryption is not configured." },
      { status: 503 },
    );
  const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    action = clean(body?.action, 30);
  const campusId = clean(body?.campusId, 80);
  if (auth.activeCampusId && campusId && campusId!==auth.activeCampusId) return Response.json({error:"Choose the selected campus."},{status:403});
  if (action === "configure_student_device") {
    if (!auth.organizationWide || !auth.attendanceDeviceAdminCampuses?.has(campusId)) {
      return Response.json({error:"A school administrator must set the student attendance device."},{status:403});
    }
    if (!await enforceRateLimit(auth,"student.biometric.device.configure",12,300)) {
      return Response.json({error:"Too many setup attempts. Try again later."},{status:429});
    }
    const name=clean(body?.name,80), expected=body?.expectedDeviceId;
    if (!name || typeof expected!=="string" || (expected && !/^[a-f0-9-]{36}$/.test(expected))) {
      return Response.json({error:"Enter a device name and refresh its current assignment."},{status:400});
    }
    const pairing=await replaceStudentAttendanceDevice(env.DB,{org:auth.organizationId,campus:campusId,actor:auth.userId,name,expected});
    if (!pairing) return Response.json({error:"The active device or campus changed. Reload and review before replacing it."},{status:409});
    return Response.json({ok:true,message:expected?"This browser replaced the previous student attendance device.":"This browser is now the school’s student attendance device."},{headers:{"Set-Cookie":pairing.cookie,"Cache-Control":"no-store"}});
  }
  if (action === "issue_challenge" || action === "scan") {
    if (!auth.allowedCampusIds.has(campusId)) return Response.json({error:"This campus is not available to you."},{status:403});
    const device=await authenticateStudentAttendanceDevice(env.DB,request,auth.organizationId,campusId);
    if (!device) return Response.json({error:"Use the school’s active student attendance browser at its assigned campus."},{status:403});
    return action === "issue_challenge" ? challenge(auth.organizationId,device) : scan(body,auth.organizationId,auth.userId,device);
  }
  const studentId = clean(body?.studentId, 80);
  if (action === "enroll") {
    const denied = await requireCampusAccess(
      auth,
      campusId,
      "student.biometric.enroll",
    );
    if (denied) return denied;
    const descriptor = body?.descriptor,
      guardianId = clean(body?.guardianId, 80);
    if (
      !validDescriptor(descriptor) ||
      body?.guardianConsent !== true ||
      !guardianId
    )
      return Response.json(
        { error: "Three valid samples and guardian consent are required." },
        { status: 400 },
      );
    const student = await env.DB.prepare(
      "SELECT s.id FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id AND e.campus_id=?3 AND e.status='active' JOIN academic_years ay ON ay.id=e.academic_year_id AND ay.is_current=1 JOIN student_guardians sg ON sg.student_id=s.id AND sg.guardian_id=?4 AND (sg.is_primary=1 OR sg.legal_guardian=1) WHERE s.id=?1 AND s.organization_id=?2 AND s.enrollment_status='active'",
    )
      .bind(studentId, auth.organizationId, campusId, guardianId)
      .first();
    if (!student)
      return Response.json(
        {
          error:
            "Student, current enrollment, or legal guardian consent is invalid.",
        },
        { status: 400 },
      );
    const secured = await encryptDescriptor(
      descriptor,
      env.BIOMETRIC_ENCRYPTION_KEY,
    );
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO biometric_student_templates (id,organization_id,campus_id,student_id,guardian_id,encrypted_descriptor,encryption_iv,sample_count,consent_recorded_at,consent_recorded_by,status) VALUES (?1,?2,?3,?4,?5,?6,?7,3,unixepoch()*1000,?8,'active') ON CONFLICT(organization_id,student_id) DO UPDATE SET campus_id=excluded.campus_id,guardian_id=excluded.guardian_id,encrypted_descriptor=excluded.encrypted_descriptor,encryption_iv=excluded.encryption_iv,consent_recorded_at=excluded.consent_recorded_at,consent_recorded_by=excluded.consent_recorded_by,status='active',updated_at=unixepoch()*1000",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campusId,
        studentId,
        guardianId,
        secured.encrypted,
        secured.iv,
        auth.userId,
      ),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'biometric.student.enroll','student',?5,'success',?6)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campusId,
        auth.userId,
        studentId,
        safeMetadata({ guardianId, consent: true, sampleCount: 3 }),
      ),
    ]);
    return Response.json({
      ok: true,
      message: "Student face template encrypted and enrolled.",
    });
  }
  return Response.json(
    { error: "Unsupported student biometric action." },
    { status: 400 },
  );
}

type ScanDevice = {id:string; campus_id:string};
async function challenge(organizationId:string, device:ScanDevice) {
  const identifier = device.id;
  const available = await assertBiometricDeviceAvailable(
    organizationId,
    device.id,
  );
  if (!available.ok)
    return Response.json({ error: available.error }, { status: 423 });
  const security = await biometricSecurityRules(
    organizationId,
    device.campus_id,
  );
  const issued = await issueLivenessChallenge(
    identifier,
    env.BIOMETRIC_ENCRYPTION_KEY!,
    security.challenge_ttl_seconds,
  );
  await storeLivenessChallenge(
    organizationId,
    device.id,
    issued.token,
    issued.expiresAt,
  );
  return Response.json(issued);
}

async function scan(
  body: Record<string, unknown> | null,
  organizationId: string,
  userId: string,
  device: ScanDevice,
) {
  const descriptor = body?.descriptor, identifier = device.id;
  if (!validDescriptor(descriptor) || body?.livenessPassed !== true)
    return Response.json({error:"A live face scan from the active student device is required."},{status:400});
  const available = await assertBiometricDeviceAvailable(
    organizationId,
    device.id,
  );
  if (!available.ok)
    return Response.json({ error: available.error }, { status: 423 });
  const security = await biometricSecurityRules(
      organizationId,
      device.campus_id,
    ),
    liveness = await verifyLivenessChallenge(
      clean(body?.challengeToken, 1200),
      identifier,
      clean(body?.challengeResult, 30),
      env.BIOMETRIC_ENCRYPTION_KEY!,
    );
  if (!liveness.ok) {
    const failure = await recordBiometricFailure(
      organizationId,
      device.campus_id,
      device.id,
      security,
      liveness.reason || "Liveness verification failed.",
    );
    return Response.json(
      {
        error: failure.locked
          ? "Liveness failures locked this device. Administrator review is required."
          : liveness.reason,
      },
      { status: failure.locked ? 423 : 400 },
    );
  }
  if (
    !(await consumeLivenessChallenge(
      organizationId,
      device.id,
      clean(body?.challengeToken, 1200),
    ))
  ) {
    const failure = await recordBiometricFailure(
      organizationId,
      device.campus_id,
      device.id,
      security,
      "Expired or replayed student liveness challenge.",
    );
    return Response.json(
      {
        error: failure.locked
          ? "Challenge replay locked this device. Administrator review is required."
          : "This liveness challenge was already used or expired.",
      },
      { status: failure.locked ? 423 : 409 },
    );
  }
  const rules = (await env.DB.prepare(
    "SELECT shift_start,late_grace_minutes,duplicate_window_seconds,match_threshold FROM biometric_campus_settings WHERE organization_id=?1 AND campus_id=?2",
  )
    .bind(organizationId, device.campus_id)
    .first<{
      shift_start: string;
      late_grace_minutes: number;
      duplicate_window_seconds: number;
      match_threshold: number;
    }>()) || {
    shift_start: "09:00",
    late_grace_minutes: 0,
    duplicate_window_seconds: 120,
    match_threshold: 0.52,
  };
  const templates = (
    await env.DB.prepare(
      "SELECT student_id,encrypted_descriptor,encryption_iv FROM biometric_student_templates WHERE organization_id=?1 AND campus_id=?2 AND status='active'",
    )
      .bind(organizationId, device.campus_id)
      .all<{
        student_id: string;
        encrypted_descriptor: string;
        encryption_iv: string;
      }>()
  ).results;
  let best: { studentId: string; distance: number } | null = null;
  for (const template of templates) {
    const saved = await decryptDescriptor(
      template.encrypted_descriptor,
      template.encryption_iv,
      env.BIOMETRIC_ENCRYPTION_KEY!,
    );
    const score = distance(descriptor, saved);
    if (!best || score < best.distance)
      best = { studentId: template.student_id, distance: score };
  }
  const eventId = crypto.randomUUID();
  if (!best || best.distance > rules.match_threshold) {
    const failure = await recordBiometricFailure(
      organizationId,
      device.campus_id,
      device.id,
      security,
      "Repeated student face mismatch triggered device lockout.",
    );
    await env.DB.prepare(
      "INSERT INTO biometric_student_scan_events (id,organization_id,campus_id,device_id,outcome,confidence,distance,liveness_passed,reason) VALUES (?1,?2,?3,?4,'no_match',?5,?6,1,'No enrolled student met the campus threshold')",
    )
      .bind(
        eventId,
        organizationId,
        device.campus_id,
        device.id,
        best ? Math.max(0, 1 - best.distance) : 0,
        best?.distance ?? null,
      )
      .run();
    return Response.json(
      {
        error: failure.locked
          ? "Repeated failures locked this device. Administrator review is required."
          : "Student not recognized. Use manual attendance fallback.",
      },
      { status: failure.locked ? 423 : 404 },
    );
  }
  const now = pakistanNow(),
    enrollment = await env.DB.prepare(
      "SELECT e.id,e.academic_year_id,e.class_id,e.section_id,s.first_name||' '||coalesce(s.last_name,'') student_name FROM enrollments e JOIN academic_years ay ON ay.id=e.academic_year_id AND ay.is_current=1 JOIN students s ON s.id=e.student_id WHERE e.organization_id=?1 AND e.campus_id=?2 AND e.student_id=?3 AND e.status='active' AND s.enrollment_status='active'",
    )
      .bind(organizationId, device.campus_id, best.studentId)
      .first<{
        id: string;
        academic_year_id: string;
        class_id: string;
        section_id: string | null;
        student_name: string;
      }>();
  if (!enrollment)
    return Response.json(
      { error: "Recognized student has no active current enrollment." },
      { status: 409 },
    );
  const existing = await env.DB.prepare(
    "SELECT id FROM student_attendance_records WHERE organization_id=?1 AND student_id=?2 AND attendance_date=?3",
  )
    .bind(organizationId, best.studentId, now.date)
    .first();
  if (existing)
    return Response.json(
      { error: "This student is already marked for today." },
      { status: 409 },
    );
  const scopeKey = `${enrollment.class_id}:${enrollment.section_id || "all"}`,
    sessionId = crypto.randomUUID(),
    status =
      timeMinutes(now.time) >
      timeMinutes(rules.shift_start) + rules.late_grace_minutes
        ? "late"
        : "present",
    recordId = crypto.randomUUID(),
    confidence = Math.max(0, Math.min(1, 1 - best.distance));
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO student_attendance_sessions (id,organization_id,academic_year_id,campus_id,class_id,section_id,scope_key,attendance_date,status,student_count,present_count,absent_count,late_count,leave_count,half_day_count,marked_by) SELECT ?1,?2,?3,?4,?5,?6,?7,?8,'draft',0,0,0,0,0,0,?9 WHERE ${activeStudentDeviceSql("?2","?10")} ON CONFLICT(organization_id,academic_year_id,campus_id,scope_key,attendance_date) DO NOTHING`,
    ).bind(
      sessionId,
      organizationId,
      enrollment.academic_year_id,
      device.campus_id,
      enrollment.class_id,
      enrollment.section_id,
      scopeKey,
      now.date,
      userId,
      device.id,
    ),
  ]);
  const session = await env.DB.prepare(
    "SELECT id FROM student_attendance_sessions WHERE organization_id=?1 AND academic_year_id=?2 AND campus_id=?3 AND scope_key=?4 AND attendance_date=?5",
  )
    .bind(
      organizationId,
      enrollment.academic_year_id,
      device.campus_id,
      scopeKey,
      now.date,
    )
    .first<{ id: string }>();
  if (!session)
    return Response.json(
      { error: "Unable to open the register. Check that this student device is still active." },
      { status: 409 },
    );
  const saved = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO student_attendance_records (id,organization_id,session_id,student_id,enrollment_id,attendance_date,status,remarks,marked_by) SELECT ?1,?2,?3,?4,?5,?6,?7,'Biometric face recognition — pending teacher review',?8 WHERE ${activeStudentDeviceSql("?2","?9")}`,
    ).bind(
      recordId,
      organizationId,
      session.id,
      best.studentId,
      enrollment.id,
      now.date,
      status,
      userId,
      device.id,
    ),
    env.DB.prepare(
      "UPDATE student_attendance_sessions SET student_count=(SELECT count(*) FROM enrollments WHERE organization_id=?1 AND academic_year_id=?2 AND campus_id=?3 AND class_id=?4 AND (?5 IS NULL AND section_id IS NULL OR section_id=?5) AND status='active'),present_count=(SELECT count(*) FROM student_attendance_records WHERE session_id=?6 AND status='present'),late_count=(SELECT count(*) FROM student_attendance_records WHERE session_id=?6 AND status='late'),updated_at=unixepoch()*1000 WHERE id=?6 AND EXISTS(SELECT 1 FROM student_attendance_records WHERE id=?7)",
    ).bind(
      organizationId,
      enrollment.academic_year_id,
      device.campus_id,
      enrollment.class_id,
      enrollment.section_id,
      session.id,
      recordId,
    ),
    env.DB.prepare(
      "INSERT INTO biometric_student_scan_events (id,organization_id,campus_id,device_id,student_id,enrollment_id,outcome,attendance_status,confidence,distance,liveness_passed) SELECT ?1,?2,?3,?4,?5,?6,'matched',?7,?8,?9,1 WHERE EXISTS(SELECT 1 FROM student_attendance_records WHERE id=?10)",
    ).bind(
      eventId,
      organizationId,
      device.campus_id,
      device.id,
      best.studentId,
      enrollment.id,
      status,
      confidence,
      best.distance,
      recordId,
    ),
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) SELECT ?1,?2,?3,?4,'biometric.student.attendance','student',?5,'success',?6 WHERE EXISTS(SELECT 1 FROM student_attendance_records WHERE id=?7)",
    ).bind(
      crypto.randomUUID(),
      organizationId,
      device.campus_id,
      userId,
      best.studentId,
      safeMetadata({
        status,
        time: now.time,
        confidence,
        sessionId: session.id,
        teacherReviewRequired: true,
      }),
      recordId,
    ),
  ]);
  if (!saved[0].meta.changes) return Response.json({error:"This student device was replaced. No attendance was marked."},{status:403});
  if (status === "late")
    await env.DB.prepare(
      "INSERT OR IGNORE INTO attendance_alerts (id,organization_id,campus_id,student_id,attendance_record_id,alert_type,status,recipient_count) VALUES (?1,?2,?3,?4,?5,'late','queued',(SELECT count(*) FROM student_guardians sg JOIN guardians g ON g.id=sg.guardian_id WHERE sg.student_id=?4 AND g.organization_id=?2 AND g.communication_opt_in=1))",
    )
      .bind(
        crypto.randomUUID(),
        organizationId,
        device.campus_id,
        best.studentId,
        recordId,
      )
      .run();
  await recordBiometricSuccess(organizationId, device.id);
  if (confidence < security.review_confidence_threshold)
    await env.DB.prepare(
      "INSERT INTO biometric_security_incidents (id,organization_id,campus_id,device_id,incident_type,severity,details,status) VALUES (?1,?2,?3,?4,'low_confidence_match','medium',?5,'open')",
    )
      .bind(
        crypto.randomUUID(),
        organizationId,
        device.campus_id,
        device.id,
        `Student match confidence ${Math.round(confidence * 100)}% requires review.`,
      )
      .run();
  return Response.json({
    ok: true,
    message: `${enrollment.student_name} marked ${status} at ${now.time}. Teacher review remains required.`,
    studentId: best.studentId,
    status,
    confidence,
  });
}

export async function PATCH(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("student_attendance.manage");
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    id = clean(body?.id, 80),
    status = clean(body?.status, 20);
  if (!id || !["active", "revoked"].includes(status))
    return Response.json(
      { error: "Invalid template control." },
      { status: 400 },
    );
  const target = await env.DB.prepare("SELECT campus_id FROM biometric_student_templates WHERE id=?1 AND organization_id=?2").bind(id, auth.organizationId).first<{campus_id:string}>();
  if (!target || (auth.activeCampusId && target.campus_id!==auth.activeCampusId) || !auth.allowedCampusIds.has(target.campus_id)) return Response.json({ error: "This template is outside your campus." }, { status: 403 });
  const result = await env.DB.prepare(
    "UPDATE biometric_student_templates SET status=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND campus_id=?4",
  )
    .bind(status, id, auth.organizationId, target.campus_id)
    .run();
  if (!result.meta.changes)
    return Response.json(
      { error: "Student template not found." },
      { status: 404 },
    );
  return Response.json({ ok: true, message: `Student template ${status}.` });
}
