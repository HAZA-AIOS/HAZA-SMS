import type {D1Database} from "@cloudflare/workers-types";
import type {AuthzContext} from "./authorization";
export type SelfQualification={id:string;title:string;institution:string;field:string;year:string};
export type StaffPersonalProfile={email:string;phone:string;whatsapp:string;bio:string;interests:string;qualifications:SelfQualification[];revision:string};
export type StaffSchoolQualification={id:string;degree:string;institution:string|null;field_of_study:string|null;completed_on:string|null};
export const staffSelfFields=["email","phone","whatsapp","bio","interests","qualifications"] as const;
const idPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function staffProfileSubject(a:AuthzContext) {
  return a.personalStaff && !a.personalStudent && !a.personalParent && !a.organizationWide &&
    a.identityProvider==="managed" && !a.mustChangePassword && a.managedAccountId && a.linkedStaffId &&
    !a.linkedStudentId && !a.linkedGuardianId
    ? [a.managedAccountId,a.organizationId,a.linkedStaffId,a.userId] as const : null;
}
const staffJoin=`FROM managed_accounts m JOIN staff s ON s.id=m.staff_id AND s.organization_id=m.organization_id AND s.status='active'
  JOIN campuses c ON c.id=s.campus_id AND c.organization_id=s.organization_id AND c.status='active'
  JOIN users u ON u.id=m.user_id AND u.status='active'`;
const staffWhere="m.id=?1 AND m.organization_id=?2 AND m.staff_id=?3 AND m.user_id=?4 AND m.account_type='staff'";
const selfJoin=`${staffJoin} LEFT JOIN staff_personal_profiles p ON p.account_id=m.id AND p.organization_id=s.organization_id AND p.staff_id=s.id`;
const rowColumns="p.email,p.phone,p.whatsapp,p.bio,p.interests,p.qualifications_json,p.revision";
type Row={email:string|null;phone:string|null;whatsapp:string|null;bio:string|null;interests:string|null;qualifications_json:string|null;revision:string|null};
function readable(row:Row):StaffPersonalProfile{
  let qualifications:SelfQualification[]=[];
  try {const list=JSON.parse(row.qualifications_json||"[]");if(Array.isArray(list))qualifications=list;}catch{/* A missing optional list is empty. */}
  return {email:row.email??"",phone:row.phone??"",whatsapp:row.whatsapp??"",bio:row.bio??"",interests:row.interests??"",qualifications,revision:row.revision??""};
}
export async function loadStaffPersonalProfile(db:D1Database,a:AuthzContext) {
  const subject=staffProfileSubject(a);
  if(!subject)return null;
  const row=await db.prepare(`SELECT ${rowColumns},s.campus_id,trim(s.first_name || ' ' || coalesce(s.last_name,'')) staffName ${selfJoin} WHERE ${staffWhere}`)
    .bind(...subject).first<Row & {staffName:string;campus_id:string}>();
  return row && a.allowedCampusIds.has(row.campus_id) ? {profile:readable(row),staffName:row.staffName,campusId:row.campus_id} : null;
}
export async function loadOfficeStaffPersonalProfile(db:D1Database,org:string,staff:string) {
  const row=await db.prepare(`SELECT ${rowColumns} FROM staff_personal_profiles p JOIN managed_accounts m
    ON m.id=p.account_id AND m.organization_id=p.organization_id AND m.staff_id=p.staff_id AND m.account_type='staff'
    WHERE p.organization_id=?1 AND p.staff_id=?2`).bind(org,staff).first<Row>();
  if(!row)return null;
  const {revision,...profile}=readable(row);
  return profile;
}
const digits=(s:string)=>s.replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632));
const invalidText=(s:string)=>/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s);
const validKeys=(v:unknown,keys:readonly string[])=>!!v && typeof v==="object" && !Array.isArray(v) &&
  Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
export function validateStaffPersonalProfile(body:unknown):{value?:StaffPersonalProfile;error?:string}{
  if(!validKeys(body,[...staffSelfFields,"revision"]))return {error:"Only the staff personal profile fields are allowed."};
  const b=body as Record<string,unknown>;
  for(const name of ["email","phone","whatsapp","bio","interests","revision"])if(typeof b[name]!=="string")return {error:"Invalid personal profile details."};
  const {email,phone,whatsapp,bio,interests,revision}=Object.fromEntries(["email","phone","whatsapp","bio","interests","revision"].map(k=>[k,(b[k] as string).trim()])) as Record<string,string>;
  if(revision && !idPattern.test(revision))return {error:"Reload your profile before saving."};
  if(email.length>254 || (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)))return {error:"Enter a valid personal email or leave it blank."};
  const normalize=(v:string)=>digits(v).replace(/[\s().-]/g,""),p=normalize(phone),w=normalize(whatsapp);
  if([phone,whatsapp].some(x=>x.length>30 || (x && !/^\+?[0-9]{7,15}$/.test(normalize(x)))))
    return {error:"Phone and WhatsApp numbers must have 7 to 15 digits, or be blank."};
  if(bio.length>600 || interests.length>240 || invalidText(bio+interests))return {error:"Keep the bio under 600 characters and skills or interests under 240."};
  if(!Array.isArray(b.qualifications) || b.qualifications.length>20)return {error:"You can add up to 20 qualifications."};
  const qualifications:SelfQualification[]=[], ids=new Set<string>();
  for(const item of b.qualifications){
    const keys=["id","title","institution","field","year"];
    if(!validKeys(item,keys) || keys.some(k=>typeof item[k]!=="string"))return {error:"Invalid qualification fields."};
    const {id,title,institution,field,year}=Object.fromEntries(keys.map(k=>[k,item[k].trim()])) as Record<string,string>;
    if(!idPattern.test(id)||ids.has(id)||title.length<2||title.length>120||institution.length<2||institution.length>120||field.length>120||invalidText(title+institution+field)||
      (year && (!/^\d{4}$/.test(year) || Number(year)<1900 || Number(year)>new Date().getFullYear()+5)))
      return {error:"Each qualification needs a title and institution. Use a valid four-digit year if provided."};
    ids.add(id);qualifications.push({id,title,institution,field,year});
  }
  return {value:{email,phone:p,whatsapp:w,bio,interests,qualifications,revision}};
}
export async function saveStaffPersonalProfile(db:D1Database,a:AuthzContext,value:StaffPersonalProfile,campusId:string){
  const subject=staffProfileSubject(a);
  if(!subject||!a.allowedCampusIds.has(campusId))return null;
  const revision=crypto.randomUUID();
  const changes=await db.batch([
    db.prepare(`INSERT INTO staff_personal_profiles(account_id,organization_id,staff_id,email,phone,whatsapp,bio,interests,qualifications_json,revision)
      SELECT m.id,m.organization_id,s.id,?5,?6,?7,?8,?9,?10,?11 ${selfJoin} WHERE ${staffWhere} AND coalesce(p.revision,'')=?12 AND s.campus_id=?13
      ON CONFLICT(account_id) DO UPDATE SET organization_id=excluded.organization_id,staff_id=excluded.staff_id,email=excluded.email,phone=excluded.phone,whatsapp=excluded.whatsapp,
      bio=excluded.bio,interests=excluded.interests,qualifications_json=excluded.qualifications_json,revision=excluded.revision,updated_at=unixepoch()*1000`)
      .bind(...subject,value.email,value.phone,value.whatsapp,value.bio,value.interests,JSON.stringify(value.qualifications),revision,value.revision,campusId),
    db.prepare(`INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
      SELECT ?1,organization_id,?2,?3,'staff.personal_profile.update','staff',staff_id,'success',?4
      FROM staff_personal_profiles WHERE account_id=?5 AND revision=?6`)
      .bind(crypto.randomUUID(),campusId,a.userId,JSON.stringify({fields:staffSelfFields}),a.managedAccountId,revision),
  ]);
  return changes[0].meta.changes?{...value,revision}:null;
}
export function staffAvatarMatchesType(bytes:Uint8Array,mime:string){
  const starts=(b:number[])=>b.every((v,i)=>bytes[i]===v);
  if(mime==="image/png")return starts([137,80,78,71,13,10,26,10]);
  if(mime==="image/jpeg")return starts([255,216,255]);
  return mime==="image/webp" && starts([82,73,70,70]) && [87,69,66,80].every((v,i)=>bytes[i+8]===v);
}
