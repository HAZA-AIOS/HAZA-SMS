import {readGeofence,evaluateLocation} from "../../../lib/attendance-geofence";
import { env } from "cloudflare:workers";
import { authorize } from "../../../lib/authorization";
import {
  decryptDescriptor,
  encryptDescriptor,
} from "../../../lib/biometric-crypto";
import {
  issueLivenessChallenge,
  verifyLivenessChallenge,
} from "../../../lib/biometric-liveness";
import {
  assertBiometricDeviceAvailable,
  biometricSecurityRules,
  consumeLivenessChallenge,
  recordBiometricFailure,
  recordBiometricSuccess,
  storeLivenessChallenge,
} from "../../../lib/biometric-security";
import {
  enforceRateLimit,
  requireSameOrigin,
  safeMetadata,
} from "../../../lib/security";
export const dynamic = "force-dynamic";
const clean = (v: unknown, n = 160) =>
    String(v ?? "")
      .trim()
      .slice(0, n),
  timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const validDescriptor = (v: unknown): v is number[] =>
  Array.isArray(v) &&
  v.length === 128 &&
  v.every((x) => Number.isFinite(x) && x >= -2 && x <= 2);
const distance = (a: number[], b: number[]) =>
  Math.sqrt(a.reduce((sum, v, i) => sum + (v - b[i]) ** 2, 0));
const timeMinutes = (v: string) =>
  Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
const pakistanNow = () => {
  const p = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Karachi",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date()),
    v = (t: string) => p.find((x) => x.type === t)?.value || "";
  return {
    date: `${v("year")}-${v("month")}-${v("day")}`,
    time: `${v("hour")}:${v("minute")}`,
  };
};
async function getCampus(org: string, id: string) {
  return env.DB.prepare(
    "SELECT id,name,is_main FROM campuses WHERE organization_id=?1 AND id=?2 AND status='active'",
  )
    .bind(org, id)
    .first<{ id: string; name: string; is_main: number }>();
}

export async function GET(request: Request) {
  const auth = await authorize("staff_attendance.view");
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  const currentBrowser = clean(request.headers.get("x-biometric-device"), 100);
  if (auth.personalStaff) {
    const staff=await env.DB.prepare("SELECT id,campus_id,first_name,last_name,employee_number,designation FROM staff WHERE organization_id=?1 AND id=?2 AND status='active'").bind(auth.organizationId,auth.linkedStaffId).first<{id:string;campus_id:string}>();
    if(!staff || !auth.allowedCampusIds.has(staff.campus_id))return Response.json({error:'Linked staff campus unavailable.'},{status:403});
    const campus=await getCampus(auth.organizationId,staff.campus_id);
    const devices=await env.DB.prepare("SELECT id,name,status,device_identifier=?5 current_browser FROM biometric_devices WHERE organization_id=?1 AND owner_user_id=?2 AND owner_staff_id=?3 AND campus_id=?4").bind(auth.organizationId,auth.userId,staff.id,staff.campus_id,currentBrowser).all();
    return Response.json({campus,campuses:[campus],staff:[staff],devices:devices.results,templates:[],events:[],shifts:[],reports:[],settings:{match_threshold:0.52},modelReady:Boolean(env.BIOMETRIC_ENCRYPTION_KEY),canManage:false,personal:true,geofence:await readGeofence(env.DB,auth.organizationId,staff.campus_id)},{headers:{'cache-control':'private, no-store'}});
  }
  const requested = clean(new URL(request.url).searchParams.get("campusId"),80);
  const selected = auth.activeCampusId || requested;
  const collective = !selected && auth.organizationWide;
  if (!collective && (!selected || !auth.allowedCampusIds.has(selected))) return Response.json({error:"Select an accessible campus."},{status:403});
  const campus = collective ? {id:"",name:"All campuses",is_main:0} : await getCampus(auth.organizationId,selected);
  if (!campus) return Response.json({error:"Campus not found."},{status:404});
  const scope = JSON.stringify(collective ? [...auth.allowedCampusIds] : [selected]);
  const now = pakistanNow();
  const [
    campuses,
    staff,
    templates,
    devices,
    events,
    settings,
    shifts,
    reports,
  ] = await Promise.all([
    env.DB.prepare(
      "SELECT id,name,is_main FROM campuses WHERE organization_id=?1 AND status='active' ORDER BY is_main DESC,name",
    )
      .bind(auth.organizationId)
      .all(),
    env.DB.prepare(
      "SELECT id,employee_number,first_name,last_name,campus_id,designation,photo_asset_id FROM staff WHERE organization_id=?1 AND campus_id IN (SELECT value FROM json_each(?2)) AND status='active' ORDER BY first_name,last_name",
    )
      .bind(auth.organizationId, scope)
      .all(),
    env.DB.prepare(
      "SELECT t.id,t.staff_id,t.status,t.sample_count,t.model_version,t.consent_recorded_at,t.created_at,s.first_name||' '||coalesce(s.last_name,'') staff_name FROM biometric_face_templates t JOIN staff s ON s.id=t.staff_id WHERE t.organization_id=?1 AND t.campus_id IN (SELECT value FROM json_each(?2)) ORDER BY s.first_name",
    )
      .bind(auth.organizationId, scope)
      .all(),
    env.DB.prepare(
      "SELECT id,name,campus_id,status,last_seen_at,created_at,CASE WHEN owner_user_id IS NULL AND owner_staff_id IS NULL AND device_identifier=?3 THEN 1 ELSE 0 END current_browser FROM biometric_devices WHERE organization_id=?1 AND campus_id IN (SELECT value FROM json_each(?2)) AND device_identifier NOT LIKE 'student-kiosk:%' ORDER BY created_at DESC",
    )
      .bind(auth.organizationId, scope, currentBrowser)
      .all(),
    env.DB.prepare(
      "SELECT e.id,e.outcome,e.attendance_action,e.confidence,e.liveness_passed,e.reason,e.created_at,s.first_name||' '||coalesce(s.last_name,'') staff_name,d.name device_name,c.name campus_name FROM biometric_scan_events e LEFT JOIN staff s ON s.id=e.staff_id LEFT JOIN biometric_devices d ON d.id=e.device_id JOIN campuses c ON c.id=e.campus_id WHERE e.organization_id=?1 AND e.campus_id IN (SELECT value FROM json_each(?2)) ORDER BY e.created_at DESC LIMIT 100",
    )
      .bind(auth.organizationId, scope)
      .all(),
    env.DB.prepare(
      "SELECT shift_start,shift_end,late_grace_minutes,early_grace_minutes,duplicate_window_seconds,match_threshold FROM biometric_campus_settings WHERE organization_id=?1 AND campus_id=?2",
    )
      .bind(auth.organizationId, campus.id)
      .first(),
    env.DB.prepare(
      "SELECT x.id,x.staff_id,x.shift_start,x.shift_end,x.status,s.first_name||' '||coalesce(s.last_name,'') staff_name FROM biometric_staff_shifts x JOIN staff s ON s.id=x.staff_id WHERE x.organization_id=?1 AND x.campus_id IN (SELECT value FROM json_each(?2)) ORDER BY s.first_name",
    )
      .bind(auth.organizationId, scope)
      .all(),
    env.DB.prepare(
      "SELECT c.id campus_id,c.name campus_name,count(DISTINCT CASE WHEN t.status='active' THEN t.staff_id END) enrolled_staff,count(DISTINCT CASE WHEN d.status='active' AND d.device_identifier NOT LIKE 'student-kiosk:%' THEN d.id END) active_devices,count(DISTINCT CASE WHEN e.outcome='matched' AND date(e.created_at/1000,'unixepoch','+5 hours')=?2 THEN e.id END) matches_today,count(DISTINCT CASE WHEN e.outcome='no_match' AND date(e.created_at/1000,'unixepoch','+5 hours')=?2 THEN e.id END) failed_today FROM campuses c LEFT JOIN biometric_face_templates t ON t.campus_id=c.id AND t.organization_id=c.organization_id LEFT JOIN biometric_devices d ON d.campus_id=c.id AND d.organization_id=c.organization_id LEFT JOIN biometric_scan_events e ON e.campus_id=c.id AND e.organization_id=c.organization_id WHERE c.organization_id=?1 AND c.status='active' AND c.id IN (SELECT value FROM json_each(?3)) GROUP BY c.id ORDER BY c.is_main DESC,c.name",
    )
      .bind(auth.organizationId, now.date, scope)
      .all(),
  ]);
  return Response.json(
    {
      campus,
      collective,
      canViewAll: auth.organizationWide && !auth.activeCampusId,
      campuses: campuses.results.filter(c => auth.allowedCampusIds.has(String(c.id)) && (!auth.activeCampusId || c.id === auth.activeCampusId)),
      staff: staff.results,
      templates: templates.results,
      devices: devices.results,
      events: events.results,
      shifts: shifts.results,
      reports: reports.results.filter(r => auth.allowedCampusIds.has(String(r.campus_id))),
      settings: settings || {
        shift_start: "09:00",
        shift_end: "13:00",
        late_grace_minutes: 0,
        early_grace_minutes: 0,
        duplicate_window_seconds: 120,
        match_threshold: 0.52,
      },
      modelReady: Boolean(env.BIOMETRIC_ENCRYPTION_KEY),
      canManage: !collective && auth.permissions.has("staff_attendance.manage"),
      canManageDevices: auth.attendanceDeviceAdminCampuses?.has(campus.id) === true,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("staff_attendance.view");
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  if (!(await enforceRateLimit(auth, "biometric.change", 100, 300)))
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
    action = clean(body?.action, 40);
  const identifier = clean(body?.deviceIdentifier, 100);
  if (identifier.startsWith('student-kiosk:')) return Response.json({error:'This device is reserved for student attendance.'},{status:403});
  const ownership = await env.DB.prepare("SELECT owner_user_id,owner_staff_id,campus_id FROM biometric_devices WHERE organization_id=?1 AND device_identifier=?2 AND status='active'").bind(auth.organizationId,identifier).first<{owner_user_id:string|null;owner_staff_id:string|null;campus_id:string}>();
  if (auth.personalStaff) {
    if (!['issue_challenge','scan'].includes(action) || !ownership || ownership.owner_user_id!==auth.userId || ownership.owner_staff_id!==auth.linkedStaffId) return Response.json({error:"Register this device using your own staff enrollment code."},{status:403});
    const activeStaff = await env.DB.prepare("SELECT s.id FROM staff s JOIN campuses c ON c.id=s.campus_id AND c.status='active' WHERE s.id=?1 AND s.organization_id=?2 AND s.campus_id=?3 AND s.status='active'").bind(auth.linkedStaffId,auth.organizationId,ownership.campus_id).first();
    if(!activeStaff || !auth.allowedCampusIds.has(ownership.campus_id))return Response.json({error:'Your staff campus access has changed. Ask the office to register this device again.'},{status:403});
  } else if (!(await authorize("staff_attendance.manage")) || ownership?.owner_user_id) return Response.json({error:"Personal devices can only record their owner's attendance."},{status:403});
  if (["issue_challenge", "scan"].includes(action) && (!ownership || !auth.allowedCampusIds.has(ownership.campus_id))) {
    return Response.json({ error: "Use an authorized device for your campus." }, { status: 403 });
  }
  if (!auth.personalStaff && auth.activeCampusId && ownership && ["issue_challenge", "scan"].includes(action) && auth.activeCampusId!==ownership.campus_id) return Response.json({error:"Use the device assigned to the selected campus."},{status:403});
  if (action === "issue_challenge") return challenge(body, auth.organizationId);
  if (action === "scan") return scan(body, auth.organizationId, auth.userId, auth.personalStaff ? auth.linkedStaffId : null);
  const campus = await getCampus(
    auth.organizationId,
    clean(body?.campusId, 80) || auth.activeCampusId || "",
  );
  if (!campus)
    return Response.json(
      { error: "Choose an active campus." },
      { status: 404 },
    );
  if ((auth.activeCampusId && campus.id !== auth.activeCampusId) || !auth.allowedCampusIds.has(campus.id)) return Response.json({ error: "You do not have access to this campus." }, { status: 403 });
  if (action === "authorize_device") {
    if (!auth.attendanceDeviceAdminCampuses?.has(campus.id)) return Response.json({ error: "A campus administrator must authorize this device." }, { status: 403 });
    const identifier = clean(body?.deviceIdentifier, 100),
      name = clean(body?.name, 100);
    if (!/^[a-zA-Z0-9-]{20,100}$/.test(identifier) || !name)
      return Response.json(
        { error: "Device name and identifier are required." },
        { status: 400 },
      );
    const result = await env.DB.prepare(
      "INSERT INTO biometric_devices (id,organization_id,campus_id,device_identifier,name,status,authorized_by) VALUES (?1,?2,?3,?4,?5,'active',?6) ON CONFLICT(organization_id,device_identifier) DO UPDATE SET name=excluded.name,status='active',authorized_by=excluded.authorized_by,updated_at=unixepoch()*1000 WHERE biometric_devices.campus_id=excluded.campus_id AND biometric_devices.owner_user_id IS NULL AND biometric_devices.owner_staff_id IS NULL",
    )
      .bind(
        crypto.randomUUID(),
        auth.organizationId,
        campus.id,
        identifier,
        name,
        auth.userId,
      )
      .run();
    if (!result.meta.changes) return Response.json({ error: "This browser is already paired to a different campus or a staff member." }, { status: 409 });
    return Response.json({
      ok: true,
      message: `This shared browser is authorized for ${campus.name}.`,
    });
  }
  if (action === "enroll") {
    const staffId = clean(body?.staffId, 80),
      descriptor = body?.descriptor;
    if (!validDescriptor(descriptor) || body?.consent !== true)
      return Response.json(
        {
          error:
            "Three valid face samples and recorded staff consent are required.",
        },
        { status: 400 },
      );
    if (
      !(await env.DB.prepare(
        "SELECT id FROM staff WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='active'",
      )
        .bind(staffId, auth.organizationId, campus.id)
        .first())
    )
      return Response.json(
        { error: `Active ${campus.name} staff member not found.` },
        { status: 404 },
      );
    const secured = await encryptDescriptor(
      descriptor,
      env.BIOMETRIC_ENCRYPTION_KEY,
    );
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO biometric_face_templates (id,organization_id,campus_id,staff_id,encrypted_descriptor,encryption_iv,sample_count,consent_recorded_at,consent_recorded_by,status) VALUES (?1,?2,?3,?4,?5,?6,3,unixepoch()*1000,?7,'active') ON CONFLICT(organization_id,staff_id) DO UPDATE SET campus_id=excluded.campus_id,encrypted_descriptor=excluded.encrypted_descriptor,encryption_iv=excluded.encryption_iv,sample_count=3,consent_recorded_at=excluded.consent_recorded_at,consent_recorded_by=excluded.consent_recorded_by,status='active',updated_at=unixepoch()*1000",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campus.id,
        staffId,
        secured.encrypted,
        secured.iv,
        auth.userId,
      ),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'biometric.staff.enroll','staff',?5,'success',?6)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campus.id,
        auth.userId,
        staffId,
        safeMetadata({
          sampleCount: 3,
          consent: true,
          campus: campus.name,
          modelVersion: "face-api-1.7.15",
        }),
      ),
    ]);
    return Response.json({
      ok: true,
      message: `Face template enrolled for ${campus.name}.`,
    });
  }
  if (action === "save_settings") {
    const start = clean(body?.shiftStart, 5),
      end = clean(body?.shiftEnd, 5),
      late = Math.max(0, Math.min(60, Number(body?.lateGraceMinutes) || 0)),
      early = Math.max(0, Math.min(60, Number(body?.earlyGraceMinutes) || 0)),
      duplicate = Math.max(
        30,
        Math.min(600, Number(body?.duplicateWindowSeconds) || 120),
      ),
      threshold = Math.max(
        0.35,
        Math.min(0.65, Number(body?.matchThreshold) || 0.52),
      );
    if (
      !timePattern.test(start) ||
      !timePattern.test(end) ||
      timeMinutes(end) <= timeMinutes(start)
    )
      return Response.json(
        { error: "Enter a valid campus shift start and end time." },
        { status: 400 },
      );
    await env.DB.prepare(
      "INSERT INTO biometric_campus_settings (id,organization_id,campus_id,shift_start,shift_end,late_grace_minutes,early_grace_minutes,duplicate_window_seconds,match_threshold,updated_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10) ON CONFLICT(organization_id,campus_id) DO UPDATE SET shift_start=excluded.shift_start,shift_end=excluded.shift_end,late_grace_minutes=excluded.late_grace_minutes,early_grace_minutes=excluded.early_grace_minutes,duplicate_window_seconds=excluded.duplicate_window_seconds,match_threshold=excluded.match_threshold,updated_by=excluded.updated_by,updated_at=unixepoch()*1000",
    )
      .bind(
        crypto.randomUUID(),
        auth.organizationId,
        campus.id,
        start,
        end,
        late,
        early,
        duplicate,
        threshold,
        auth.userId,
      )
      .run();
    return Response.json({
      ok: true,
      message: `${campus.name} biometric rules updated.`,
    });
  }
  if (action === "save_shift") {
    const staffId = clean(body?.staffId, 80),
      start = clean(body?.shiftStart, 5),
      end = clean(body?.shiftEnd, 5);
    if (
      !timePattern.test(start) ||
      !timePattern.test(end) ||
      timeMinutes(end) <= timeMinutes(start)
    )
      return Response.json(
        { error: "Enter a valid staff shift." },
        { status: 400 },
      );
    if (
      !(await env.DB.prepare(
        "SELECT id FROM staff WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='active'",
      )
        .bind(staffId, auth.organizationId, campus.id)
        .first())
    )
      return Response.json(
        { error: "Staff member does not belong to the selected campus." },
        { status: 404 },
      );
    await env.DB.prepare(
      "INSERT INTO biometric_staff_shifts (id,organization_id,campus_id,staff_id,shift_start,shift_end,status,updated_by) VALUES (?1,?2,?3,?4,?5,?6,'active',?7) ON CONFLICT(organization_id,staff_id) DO UPDATE SET campus_id=excluded.campus_id,shift_start=excluded.shift_start,shift_end=excluded.shift_end,status='active',updated_by=excluded.updated_by,updated_at=unixepoch()*1000",
    )
      .bind(
        crypto.randomUUID(),
        auth.organizationId,
        campus.id,
        staffId,
        start,
        end,
        auth.userId,
      )
      .run();
    return Response.json({
      ok: true,
      message: "Individual staff shift saved.",
    });
  }
  return Response.json(
    { error: "Unsupported biometric action." },
    { status: 400 },
  );
}

async function challenge(body: Record<string, unknown> | null, org: string) {
  const identifier = clean(body?.deviceIdentifier, 100),
    device = await env.DB.prepare(
      "SELECT id,campus_id FROM biometric_devices WHERE organization_id=?1 AND device_identifier=?2 AND status='active'",
    )
      .bind(org, identifier)
      .first<{ id: string; campus_id: string }>();
  if (!device)
    return Response.json(
      { error: "This device is not authorized." },
      { status: 403 },
    );
  const available = await assertBiometricDeviceAvailable(org, device.id);
  if (!available.ok)
    return Response.json({ error: available.error }, { status: 423 });
  const rules = await biometricSecurityRules(org, device.campus_id);
  const issued = await issueLivenessChallenge(
    identifier,
    env.BIOMETRIC_ENCRYPTION_KEY!,
    rules.challenge_ttl_seconds,
  );
  await storeLivenessChallenge(org, device.id, issued.token, issued.expiresAt);
  return Response.json(issued);
}

async function scan(
  body: Record<string, unknown> | null,
  org: string,
  userId: string,
  ownStaffId: string | null = null,
) {
  const descriptor = body?.descriptor,
    identifier = clean(body?.deviceIdentifier, 100);
  if (
    !validDescriptor(descriptor) ||
    !identifier ||
    body?.livenessPassed !== true
  )
    return Response.json(
      { error: "A live face scan from an authorized device is required." },
      { status: 400 },
    );
  const device = await env.DB.prepare(
    "SELECT d.id,d.campus_id,c.name campus_name FROM biometric_devices d JOIN campuses c ON c.id=d.campus_id WHERE d.organization_id=?1 AND d.device_identifier=?2 AND d.status='active' AND c.status='active'",
  )
    .bind(org, identifier)
    .first<{ id: string; campus_id: string; campus_name: string }>();
  if (!device)
    return Response.json(
      { error: "This device is not authorized for biometric attendance." },
      { status: 403 },
    );
  if(ownStaffId){
    const policy=await readGeofence(env.DB,org,device.campus_id);
    if(policy.mode!=='off'){
      const result=evaluateLocation(policy,body?.location);
      await env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,'attendance.geofence.check','staff',?5,?6,?7)").bind(crypto.randomUUID(),org,device.campus_id,userId,ownStaffId,result.ok?'success':policy.mode==='test'?'success':'denied',JSON.stringify({mode:policy.mode,...result})).run();
      if(!result.ok&&policy.mode==='enforce')return Response.json({error:result.error},{status:403});
    }
  }
  const available = await assertBiometricDeviceAvailable(org, device.id);
  if (!available.ok)
    return Response.json({ error: available.error }, { status: 423 });
  const security = await biometricSecurityRules(org, device.campus_id),
    liveness = await verifyLivenessChallenge(
      clean(body?.challengeToken, 1200),
      identifier,
      clean(body?.challengeResult, 30),
      env.BIOMETRIC_ENCRYPTION_KEY!,
    );
  if (!liveness.ok) {
    const failure = await recordBiometricFailure(
      org,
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
      org,
      device.id,
      clean(body?.challengeToken, 1200),
    ))
  ) {
    const failure = await recordBiometricFailure(
      org,
      device.campus_id,
      device.id,
      security,
      "Expired or replayed staff liveness challenge.",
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
  const settings = await env.DB.prepare(
      "SELECT shift_start,shift_end,late_grace_minutes,early_grace_minutes,duplicate_window_seconds,match_threshold FROM biometric_campus_settings WHERE organization_id=?1 AND campus_id=?2",
    )
      .bind(org, device.campus_id)
      .first<{
        shift_start: string;
        shift_end: string;
        late_grace_minutes: number;
        early_grace_minutes: number;
        duplicate_window_seconds: number;
        match_threshold: number;
      }>(),
    rules = settings || {
      shift_start: "09:00",
      shift_end: "13:00",
      late_grace_minutes: 0,
      early_grace_minutes: 0,
      duplicate_window_seconds: 120,
      match_threshold: 0.52,
    };
  const templates = (
    await env.DB.prepare(
      "SELECT staff_id,encrypted_descriptor,encryption_iv FROM biometric_face_templates WHERE organization_id=?1 AND campus_id=?2 AND status='active' AND (?3 IS NULL OR staff_id=?3)",
    )
      .bind(org, device.campus_id, ownStaffId)
      .all<{
        staff_id: string;
        encrypted_descriptor: string;
        encryption_iv: string;
      }>()
  ).results;
  let best: { staffId: string; distance: number } | null = null;
  for (const t of templates) {
    const enrolled = await decryptDescriptor(
      t.encrypted_descriptor,
      t.encryption_iv,
      env.BIOMETRIC_ENCRYPTION_KEY!,
    );
    const score = distance(descriptor, enrolled);
    if (!best || score < best.distance)
      best = { staffId: t.staff_id, distance: score };
  }
  const eventId = crypto.randomUUID();
  if (!best || best.distance > rules.match_threshold) {
    const failure = await recordBiometricFailure(
      org,
      device.campus_id,
      device.id,
      security,
      "Repeated staff face mismatch triggered device lockout.",
    );
    await env.DB.prepare(
      "INSERT INTO biometric_scan_events (id,organization_id,campus_id,device_id,outcome,confidence,distance,liveness_passed,reason) VALUES (?1,?2,?3,?4,'no_match',?5,?6,1,'No enrolled face met the campus threshold')",
    )
      .bind(
        eventId,
        org,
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
          : `Face not recognized at ${device.campus_name}. Use manual attendance fallback.`,
      },
      { status: failure.locked ? 423 : 404 },
    );
  }
  const recent = await env.DB.prepare(
    "SELECT created_at FROM biometric_scan_events WHERE organization_id=?1 AND campus_id=?2 AND staff_id=?3 AND outcome='matched' ORDER BY created_at DESC LIMIT 1",
  )
    .bind(org, device.campus_id, best.staffId)
    .first<{ created_at: number }>();
  if (
    recent &&
    Date.now() - recent.created_at < rules.duplicate_window_seconds * 1000
  )
    return Response.json(
      {
        error: `Duplicate scan prevented. Wait ${rules.duplicate_window_seconds} seconds.`,
      },
      { status: 409 },
    );
  const now = pakistanNow(),
    shift = await env.DB.prepare(
      "SELECT shift_start,shift_end FROM biometric_staff_shifts WHERE organization_id=?1 AND campus_id=?2 AND staff_id=?3 AND status='active'",
    )
      .bind(org, device.campus_id, best.staffId)
      .first<{ shift_start: string; shift_end: string }>(),
    start = shift?.shift_start || rules.shift_start,
    end = shift?.shift_end || rules.shift_end;
  const attendance = await env.DB.prepare(
      "SELECT id,check_in,check_out FROM staff_attendance WHERE organization_id=?1 AND staff_id=?2 AND attendance_date=?3",
    )
      .bind(org, best.staffId, now.date)
      .first<{
        id: string;
        check_in: string | null;
        check_out: string | null;
      }>(),
    action = attendance?.check_in ? "check_out" : "check_in",
    late = Math.max(
      0,
      timeMinutes(now.time) - timeMinutes(start) - rules.late_grace_minutes,
    ),
    early = Math.max(
      0,
      timeMinutes(end) - timeMinutes(now.time) - rules.early_grace_minutes,
    ),
    status = late > 0 ? "late" : "present",
    attendanceId = attendance?.id || crypto.randomUUID();
  const attendanceStatement =
    action === "check_in"
      ? env.DB.prepare(
          "INSERT INTO staff_attendance (id,organization_id,campus_id,staff_id,attendance_date,status,check_in,late_minutes,early_departure_minutes,notes,recorded_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,0,'Biometric face recognition',?9) ON CONFLICT(organization_id,staff_id,attendance_date) DO UPDATE SET status=excluded.status,check_in=coalesce(staff_attendance.check_in,excluded.check_in),late_minutes=excluded.late_minutes,notes=excluded.notes,recorded_by=excluded.recorded_by,updated_at=unixepoch()*1000",
        ).bind(
          attendanceId,
          org,
          device.campus_id,
          best.staffId,
          now.date,
          status,
          now.time,
          late,
          userId,
        )
      : env.DB.prepare(
          "UPDATE staff_attendance SET check_out=?1,worked_minutes=max(0,(cast(substr(?1,1,2) as integer)*60+cast(substr(?1,4,2) as integer))-(cast(substr(check_in,1,2) as integer)*60+cast(substr(check_in,4,2) as integer))),early_departure_minutes=?2,notes=?3,recorded_by=?4,updated_at=unixepoch()*1000 WHERE id=?5 AND organization_id=?6",
        ).bind(
          now.time,
          early,
          early > 0
            ? `Biometric face recognition · ${early} minutes early`
            : "Biometric face recognition",
          userId,
          attendanceId,
          org,
        );
  const confidence = Math.max(0, Math.min(1, 1 - best.distance));
  await env.DB.batch([
    attendanceStatement,
    env.DB.prepare(
      "INSERT INTO biometric_scan_events (id,organization_id,campus_id,device_id,staff_id,outcome,attendance_action,confidence,distance,liveness_passed,reason) VALUES (?1,?2,?3,?4,?5,'matched',?6,?7,?8,1,?9)",
    ).bind(
      eventId,
      org,
      device.campus_id,
      device.id,
      best.staffId,
      action,
      confidence,
      best.distance,
      action === "check_out" && early > 0 ? `${early} minutes early` : null,
    ),
    env.DB.prepare(
      "UPDATE biometric_devices SET last_seen_at=unixepoch()*1000,updated_at=unixepoch()*1000 WHERE id=?1",
    ).bind(device.id),
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'biometric.attendance.match','staff',?5,'success',?6)",
    ).bind(
      crypto.randomUUID(),
      org,
      device.campus_id,
      userId,
      best.staffId,
      safeMetadata({
        attendanceAction: action,
        confidence,
        deviceId: device.id,
        shiftStart: start,
        shiftEnd: end,
        lateMinutes: late,
        earlyMinutes: early,
      }),
    ),
  ]);
  await recordBiometricSuccess(org, device.id);
  if (confidence < security.review_confidence_threshold)
    await env.DB.prepare(
      "INSERT INTO biometric_security_incidents (id,organization_id,campus_id,device_id,incident_type,severity,details,status) VALUES (?1,?2,?3,?4,'low_confidence_match','medium',?5,'open')",
    )
      .bind(
        crypto.randomUUID(),
        org,
        device.campus_id,
        device.id,
        `Staff match confidence ${Math.round(confidence * 100)}% requires review.`,
      )
      .run();
  const staff = await env.DB.prepare(
    "SELECT first_name||' '||coalesce(last_name,'') name FROM staff WHERE id=?1 AND organization_id=?2",
  )
    .bind(best.staffId, org)
    .first<{ name: string }>();
  return Response.json({
    ok: true,
    message: `${staff?.name || "Staff member"} ${action === "check_in" ? "checked in" : "checked out"} at ${now.time} · ${device.campus_name}.`,
    staffId: best.staffId,
    attendanceAction: action,
    confidence,
    lateMinutes: late,
    earlyMinutes: early,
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
    type = clean(body?.type, 20),
    id = clean(body?.id, 80),
    status = clean(body?.status, 20),
    statuses =
      type === "shift" ? ["active", "inactive"] : ["active", "revoked"];
  if (
    !id ||
    !statuses.includes(status) ||
    !["device", "template", "shift"].includes(type)
  )
    return Response.json(
      { error: "Invalid biometric control change." },
      { status: 400 },
    );
  const table =
      type === "device"
        ? "biometric_devices"
        : type === "template"
          ? "biometric_face_templates"
          : "biometric_staff_shifts";
  const target = await env.DB.prepare(`SELECT campus_id FROM ${table} WHERE id=?1 AND organization_id=?2${type === 'device' ? " AND device_identifier NOT LIKE 'student-kiosk:%'" : ''}`).bind(id, auth.organizationId).first<{campus_id:string}>();
  if (!target || (auth.activeCampusId && target.campus_id!==auth.activeCampusId) || !auth.allowedCampusIds.has(target.campus_id) || (type === "device" && !auth.attendanceDeviceAdminCampuses?.has(target.campus_id))) {
    return Response.json({ error: "This biometric record is outside your administration scope." }, { status: 403 });
  }
  const result = await env.DB.prepare(
      `UPDATE ${table} SET status=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND campus_id=?4`,
    )
      .bind(status, id, auth.organizationId, target.campus_id)
      .run();
  if (!result.meta.changes)
    return Response.json(
      { error: "Biometric record not found." },
      { status: 404 },
    );
  await env.DB.prepare(
    "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,?6,'success',?7)",
  )
    .bind(
      crypto.randomUUID(),
      auth.organizationId,
      auth.userId,
      `biometric.${type}.${status}`,
      `biometric_${type}`,
      id,
      safeMetadata({ status }),
    )
    .run();
  return Response.json({ ok: true, message: `${type} ${status}.` });
}
