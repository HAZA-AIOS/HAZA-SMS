import type { D1Database } from "@cloudflare/workers-types";

const slot = "$.studentAttendanceDeviceId";
const pointer = `json_extract(attendance_rules_json,'${slot}')`;
export type StudentAttendanceDevice = { id: string; campus_id: string; campus_name: string; name: string; campus_status: string; status: string };
const sha256 = async (value: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))), b => b.toString(16).padStart(2, "0")).join("");
const cookieName = async (org: string) => `__Host-haza-student-${(await sha256(org)).slice(0, 32)}`;
const identifier = async (org: string, token: string) => `student-kiosk:${await sha256(org + ":" + token)}`;

export async function getStudentAttendanceDevice(db: D1Database, org: string) {
  return db.prepare(
    `SELECT d.id,d.campus_id,c.name campus_name,c.status campus_status,d.name,d.status FROM organization_settings o
     JOIN biometric_devices d ON d.organization_id=o.organization_id AND d.id=json_extract(o.attendance_rules_json,'${slot}')
     JOIN campuses c ON c.id=d.campus_id AND c.organization_id=d.organization_id WHERE o.organization_id=?1 AND d.device_identifier LIKE 'student-kiosk:%'`,
  ).bind(org).first<StudentAttendanceDevice>();
}

export async function authenticateStudentAttendanceDevice(db: D1Database, request: Request, org: string, campus: string) {
  const name = await cookieName(org);
  const token = request.headers.get("cookie")?.split(/;\s*/).find(part => part.startsWith(name + "="))?.slice(name.length + 1);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const credential = await identifier(org, token);
  return db.prepare(
    `SELECT d.id,d.campus_id FROM organization_settings o
     JOIN biometric_devices d ON d.organization_id=o.organization_id AND d.id=json_extract(o.attendance_rules_json,'${slot}')
     JOIN campuses c ON c.id=d.campus_id AND c.organization_id=d.organization_id AND c.status='active'
     WHERE o.organization_id=?1 AND d.campus_id=?2 AND d.device_identifier=?3 AND d.status='active'`,
  ).bind(org, campus, credential).first<{id:string; campus_id:string}>();
}

export async function replaceStudentAttendanceDevice(db: D1Database, values: {
  org: string; campus: string; actor: string; name: string; expected: string;
}) {
  const {org,campus,actor,name,expected}=values;
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("");
  const id=crypto.randomUUID();
  const credential=await identifier(org,token);
  // D1 runs the batch transactionally. Only a request with the current slot ID can win.
  const results = await db.batch([
    db.prepare("INSERT OR IGNORE INTO organization_settings(organization_id) VALUES(?1)").bind(org),
    db.prepare(`INSERT INTO biometric_devices(id,organization_id,campus_id,device_identifier,name,status,authorized_by)
      SELECT ?1,?2,?3,?4,?5,'active',?6 FROM organization_settings
      WHERE organization_id=?2 AND coalesce(${pointer},'')=?7
      AND EXISTS(SELECT 1 FROM campuses WHERE id=?3 AND organization_id=?2 AND status='active')`).bind(id,org,campus,credential,name,actor,expected),
    db.prepare(`UPDATE organization_settings SET attendance_rules_json=json_set(attendance_rules_json,'${slot}',?2),updated_at=unixepoch()*1000
      WHERE organization_id=?1 AND EXISTS(SELECT 1 FROM biometric_devices WHERE organization_id=?1 AND id=?2)`).bind(org,id),
    db.prepare(`UPDATE biometric_devices SET status='revoked',updated_at=unixepoch()*1000 WHERE organization_id=?1 AND id=?2
      AND device_identifier LIKE 'student-kiosk:%' AND EXISTS(SELECT 1 FROM biometric_devices WHERE organization_id=?1 AND id=?3)`).bind(org,expected,id),
    db.prepare(`INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
      SELECT ?1,?2,?3,?4,?5,'biometric_device',?6,'success',?7 FROM biometric_devices WHERE organization_id=?2 AND id=?6`)
      .bind(crypto.randomUUID(),org,campus,actor,expected?"student_attendance.device.replace":"student_attendance.device.register",id,JSON.stringify({previousDeviceId:expected||null})),
  ]);
  if (!results[1].meta.changes) return null;
  return {cookie: `${await cookieName(org)}=${token}; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Strict`};
}

// The write must also check the current slot, in case a scan was in flight when it was replaced.
export const activeStudentDeviceSql = (orgParam: string, idParam: string) =>
  `EXISTS (SELECT 1 FROM organization_settings so
       JOIN biometric_devices sd ON sd.organization_id=so.organization_id AND sd.id=json_extract(so.attendance_rules_json,'${slot}')
       JOIN campuses sc ON sc.id=sd.campus_id AND sc.organization_id=sd.organization_id AND sc.status='active'
       WHERE so.organization_id=${orgParam} AND sd.id=${idParam} AND sd.status='active')`;
