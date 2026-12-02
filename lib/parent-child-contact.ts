import type { D1Database } from "@cloudflare/workers-types";
import type { AuthzContext } from "./authorization";

export type ChildContact = { phone:string; email:string; homeAddress:string; revision:string };
export const childContactFields = ["phone","email","homeAddress"] as const;
const keys = [...childContactFields,"revision"];
export function childContactSubject(a:AuthzContext,id:string) {
  return a.personalParent && !a.organizationWide && !a.personalStaff && !a.personalStudent &&
    !a.linkedStudentId && !a.linkedStaffId && !a.mustChangePassword && a.identityProvider==="managed" &&
    a.managedAccountId && a.linkedGuardianId && /^[a-zA-Z0-9_-]{1,100}$/.test(id)
    ? [a.organizationId,id,a.linkedGuardianId,a.managedAccountId,a.userId] as const : null;
}
const eligible = `FROM students s
  JOIN student_guardians sg ON sg.student_id=s.id AND sg.legal_guardian=1 AND sg.receives_academic=1
  JOIN guardians g ON g.id=sg.guardian_id AND g.organization_id=s.organization_id AND g.status='active'
  JOIN managed_accounts m ON m.guardian_id=g.id AND m.organization_id=g.organization_id AND m.account_type='parent'
  JOIN users u ON u.id=m.user_id AND u.status='active'
  LEFT JOIN student_family_contacts p ON p.student_id=s.id AND p.organization_id=s.organization_id`;
const scope = `s.organization_id=?1 AND s.id=?2 AND g.id=?3 AND m.id=?4 AND u.id=?5 AND s.enrollment_status='active'
  AND EXISTS(SELECT 1 FROM enrollments e JOIN campuses c ON c.id=e.campus_id AND c.organization_id=e.organization_id AND c.status='active'
    WHERE e.student_id=s.id AND e.organization_id=s.organization_id AND e.status='active')`;

export async function canEditChildContact(db:D1Database,a:AuthzContext,id:string) {
  const args=childContactSubject(a,id);
  return !!args && !!await db.prepare(`SELECT 1 ${eligible} WHERE ${scope}`).bind(...args).first();
}

export async function loadChildContact(db:D1Database,a:AuthzContext,id:string) {
  const args=childContactSubject(a,id);
  if(!args)return null;
  return db.prepare(`SELECT s.id studentId, trim(s.first_name || ' ' || coalesce(s.last_name,'')) studentName,
    CASE WHEN p.student_id IS NULL THEN coalesce(s.phone,'') ELSE coalesce(p.phone,'') END phone,
    CASE WHEN p.student_id IS NULL THEN coalesce(s.email,'') ELSE coalesce(p.email,'') END email,
    CASE WHEN p.student_id IS NULL THEN trim(
      coalesce(nullif(trim(s.address_line1),'' )||char(10),'') || coalesce(nullif(trim(s.address_line2),'' )||char(10),'') ||
      coalesce(nullif(trim(s.city),'' )||' ','') || coalesce(nullif(trim(s.province),'' )||' ','') || coalesce(s.postal_code,'')
    ) ELSE coalesce(p.home_address,'') END homeAddress,
    coalesce(p.revision,'') revision ${eligible} WHERE ${scope}`).bind(...args).first<ChildContact & {studentId:string;studentName:string}>();
}

export function validateChildContact(body:unknown) {
  if(!body || typeof body!=="object" || Array.isArray(body))return null;
  const v=body as Record<string,unknown>;
  if(Object.keys(v).length!==keys.length || keys.some(k=>typeof v[k]!=="string"))return null;
  const input=v as Record<(typeof keys)[number],string>,revision=input.revision;
  if(revision && !/^[a-f0-9-]{36}$/.test(revision))return null;
  const email=input.email.trim(),homeAddress=input.homeAddress.trim();
  const raw=input.phone.trim().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632));
  const phone=raw.replace(/[\s().-]/g,"");
  if(raw.length>30 || (raw && !/^\+?[0-9]{7,15}$/.test(phone)))return null;
  if(email.length>254 || (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)))return null;
  if(homeAddress.length>600 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(homeAddress))return null;
  return {phone,email,homeAddress,revision};
}

export async function saveChildContact(db:D1Database,a:AuthzContext,id:string,value:ChildContact) {
  const args=childContactSubject(a,id);
  if(!args)return null;
  const revision=crypto.randomUUID();
  const result=await db.batch([
    db.prepare(`INSERT INTO student_family_contacts(student_id,organization_id,phone,email,home_address,revision)
      SELECT s.id,s.organization_id,?6,?7,?8,?9 ${eligible} WHERE ${scope} AND coalesce(p.revision,'')=?10
      ON CONFLICT(student_id) DO UPDATE SET phone=excluded.phone,email=excluded.email,home_address=excluded.home_address,
      revision=excluded.revision,updated_at=unixepoch()*1000 WHERE student_family_contacts.organization_id=excluded.organization_id`)
      .bind(...args,value.phone||null,value.email||null,value.homeAddress||null,revision,value.revision),
    db.prepare(`INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
      SELECT ?1,p.organization_id,s.home_campus_id,?2,'student.family_contact.update','student',p.student_id,'success',?3
      FROM student_family_contacts p JOIN students s ON s.id=p.student_id AND s.organization_id=p.organization_id
      WHERE p.organization_id=?4 AND p.student_id=?5 AND p.revision=?6`)
      .bind(crypto.randomUUID(),a.userId,JSON.stringify({fields:childContactFields}),a.organizationId,id,revision),
  ]);
  return result[0].meta.changes ? {...value,revision} : null;
}
