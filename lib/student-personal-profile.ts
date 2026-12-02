import type { D1Database } from "@cloudflare/workers-types";
import type { AuthzContext } from "./authorization";
import { isDashboardTheme } from "./dashboard-theme";

export type StudentLanguage = "en" | "ur";
export type StudentPersonalProfile = {
  displayName: string;
  appLanguage: StudentLanguage;
  personalEmail: string;
  personalPhone: string;
};
export const studentProfileFields = ["displayName","appLanguage","theme","personalEmail","personalPhone"] as const;

export function studentProfileSubject(auth: AuthzContext) {
  return auth.personalStudent && auth.identityProvider === "managed" && !auth.mustChangePassword &&
    auth.managedAccountId && auth.linkedStudentId
    ? [auth.managedAccountId,auth.organizationId,auth.linkedStudentId,auth.userId] as const : null;
}

const linked = `FROM managed_accounts m JOIN students s ON s.id=m.student_id AND s.organization_id=m.organization_id
  JOIN users u ON u.id=m.user_id AND u.status='active'`;
const scope = "m.id=?1 AND m.organization_id=?2 AND m.student_id=?3 AND m.user_id=?4 AND m.account_type='student' AND s.enrollment_status='active'";

export async function loadStudentPersonalProfile(db:D1Database,auth:AuthzContext):Promise<StudentPersonalProfile|null>{
  const subject=studentProfileSubject(auth);
  if(!subject)return null;
  return db.prepare(`SELECT coalesce(p.display_name,u.display_name) displayName,coalesce(p.app_language,'en') appLanguage,
    coalesce(p.personal_email,'') personalEmail,coalesce(p.personal_phone,'') personalPhone ${linked}
    LEFT JOIN student_personal_profiles p ON p.account_id=m.id AND p.organization_id=m.organization_id AND p.student_id=m.student_id
    WHERE ${scope}`).bind(...subject).first<StudentPersonalProfile>();
}

export function validateStudentProfile(body:unknown){
  if(!body || typeof body!=="object" || Array.isArray(body)) return {error:"Invalid profile data."} as const;
  const v=body as Record<string,unknown>;
  if(Object.keys(v).length!==studentProfileFields.length || studentProfileFields.some(k=>typeof v[k]!=="string"))
    return {error:"Only the five student profile fields can be changed."} as const;
  const displayName=(v.displayName as string).trim().normalize("NFC");
  const personalEmail=(v.personalEmail as string).trim();
  const phoneInput=(v.personalPhone as string).trim().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632));
  const personalPhone=phoneInput.replace(/[\s().-]/g,"");
  if(displayName.length<2 || displayName.length>80 || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(displayName))
    return {error:"Enter a display name between 2 and 80 characters."} as const;
  if(personalEmail && (personalEmail.length>254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(personalEmail)))
    return {error:"Enter a valid personal email or leave it blank."} as const;
  if((personalPhone && !/^\+?[0-9]{7,15}$/.test(personalPhone)) || (phoneInput && !personalPhone))
    return {error:"Enter a personal phone number with 7 to 15 digits, or leave it blank."} as const;
  if(v.appLanguage!=="en" && v.appLanguage!=="ur")return {error:"Choose English or Urdu."} as const;
  if(!isDashboardTheme(v.theme))return {error:"Choose an available dashboard theme."} as const;
  return {value:{displayName,personalEmail,personalPhone,appLanguage:v.appLanguage as StudentLanguage,theme:v.theme}} as const;
}

export async function saveStudentPersonalProfile(db:D1Database,auth:AuthzContext,profile:NonNullable<ReturnType<typeof validateStudentProfile>["value"]>){
  const subject=studentProfileSubject(auth);
  if(!subject)return false;
  const results=await db.batch([
    db.prepare(`INSERT INTO student_personal_profiles(account_id,organization_id,student_id,display_name,app_language,personal_email,personal_phone)
      SELECT m.id,m.organization_id,m.student_id,?5,?6,?7,?8 ${linked} WHERE ${scope}
      ON CONFLICT(account_id) DO UPDATE SET organization_id=excluded.organization_id,student_id=excluded.student_id,display_name=excluded.display_name,
      app_language=excluded.app_language,personal_email=excluded.personal_email,personal_phone=excluded.personal_phone,updated_at=unixepoch()*1000`)
      .bind(...subject,profile.displayName,profile.appLanguage,profile.personalEmail||null,profile.personalPhone||null),
    db.prepare(`UPDATE users SET dashboard_theme=?5,updated_at=unixepoch()*1000
      WHERE id=?4 AND EXISTS(SELECT 1 ${linked} WHERE ${scope})`).bind(...subject,profile.theme),
    db.prepare(`INSERT INTO audit_logs(id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
      SELECT ?5,?2,?4,'account.student_profile.update','managed_account',?1,'success',?6 ${linked} WHERE ${scope}`)
      .bind(...subject,crypto.randomUUID(),JSON.stringify({fields:studentProfileFields})),
  ]);
  return !!results[0].meta.changes;
}
