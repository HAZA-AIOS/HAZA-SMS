import { env } from "cloudflare:workers";
import { authorize, canAccessCampus, type AuthzContext } from "./authorization";
import { canTeach } from "./assessment-safety";
import { familyChildren } from "./family-access";
import { enforceRateLimit, requireSameOrigin } from "./security";

export const PAGE = 25;
export type Role = "manager" | "teacher" | "student" | "parent";
export type StudyActor = { auth: AuthzContext; role: Role };
export const textValue = (v: unknown, n = 160) => typeof v === "string" ? v.trim().slice(0, n) : "";
export const offsetOf = (v: string | null) => Math.max(0, Math.min(1000000, Math.floor(Number(v) || 0)));
export const json = (data: unknown, status = 200) => Response.json(data, {status, headers:{"cache-control":"private, no-store"}});
export const error = (message: string, status = 400) => json({error:message}, status);
export async function actor(): Promise<StudyActor | null> {
  const auth = await authorize();
  if (!auth || !(auth.permissions.has("learning.view") || auth.permissions.has("assignments.view"))) return null;
  if (auth.personalStudent || auth.linkedStudentId) return auth.linkedStudentId ? {auth,role:"student"} : null;
  if (auth.personalParent || auth.linkedGuardianId) return auth.linkedGuardianId ? {auth,role:"parent"} : null;
  if (!auth.organizationWide && (auth.personalStaff || auth.linkedStaffId)) return auth.linkedStaffId ? {auth,role:"teacher"} : null;
  return auth.permissions.has("assignments.manage") ? {auth,role:"manager"} : null;
}
export async function writer(request:Request, action:string) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const who = await actor();
  if (!who) return error("Sign in with an authorized school account.",403);
  if (!await enforceRateLimit(who.auth, "study."+action, 80, 300)) return error("Please try again shortly.",429);
  return who;
}
export const staff = (role:Role) => role === "teacher" || role === "manager";
export const campusIds = (a:AuthzContext) => a.campuses.filter(c=>canAccessCampus(a,c.id) && (!a.activeCampusId || c.id===a.activeCampusId)).map(c=>c.id);
export const campusOK = (a:AuthzContext,id:string) => canAccessCampus(a,id) && (!a.activeCampusId || a.activeCampusId===id);
export async function children(a:AuthzContext) {
  return (await familyChildren(env.DB,a)).filter(c=>c.receives_academic===1).map(c=>({id:c.id,name:[c.first_name,c.last_name].filter(Boolean).join(" ")}));
}
export async function childFor(who:StudyActor, requested:string) {
  if (who.role==="student") return !requested || requested===who.auth.linkedStudentId ? who.auth.linkedStudentId : null;
  if (who.role==="parent" && requested && (await children(who.auth)).some(c=>c.id===requested)) return requested;
  return null;
}
export async function learnerCourses(org:string,student:string) {
  return (await env.DB.prepare(`SELECT DISTINCT e.campus_id,c.grade_level_id,coalesce(g.name,c.name) grade FROM enrollments e
    JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id AND s.enrollment_status='active'
    JOIN classes c ON c.id=e.class_id AND c.organization_id=e.organization_id
    LEFT JOIN grade_levels g ON g.id=c.grade_level_id AND g.organization_id=e.organization_id
    WHERE e.organization_id=? AND e.student_id=? AND e.status='active'`).bind(org,student).all<{campus_id:string;grade_level_id:string;grade:string}>()).results;
}
export type Target={campusId:string;academicYearId:string;classId:string;sectionId:string;subjectId:string};
export function targetFrom(read:(k:string)=>unknown):Target {
  return {campusId:textValue(read("campusId"),80),academicYearId:textValue(read("academicYearId"),80),classId:textValue(read("classId"),80),sectionId:textValue(read("sectionId"),80),subjectId:textValue(read("subjectId"),80)};
}
export async function verifiedTarget(who:StudyActor,t:Target) {
  if (!staff(who.role) || !campusOK(who.auth,t.campusId)) return null;
  const row=await env.DB.prepare(`SELECT c.id,c.grade_level_id FROM classes c
    JOIN academic_years y ON y.organization_id=c.organization_id AND y.id=? AND y.status='active'
    JOIN subjects s ON s.organization_id=c.organization_id AND s.id=? AND s.status='active'
    WHERE c.organization_id=? AND c.id=? AND c.status='active' AND (c.campus_id IS NULL OR c.campus_id=?)
    AND (c.academic_year_id IS NULL OR c.academic_year_id=y.id) AND (?='' OR EXISTS
      (SELECT 1 FROM sections se WHERE se.id=? AND se.organization_id=c.organization_id AND se.campus_id=? AND se.class_id=c.id AND se.status='active'))`).bind(t.academicYearId,t.subjectId,who.auth.organizationId,t.classId,t.campusId,t.sectionId,t.sectionId,t.campusId).first<{id:string;grade_level_id:string}>();
  if (!row || !await canTeach(env.DB,who.auth,{campus_id:t.campusId,academic_year_id:t.academicYearId,class_id:t.classId,section_id:t.sectionId||null,subject_id:t.subjectId})) return null;
  return row;
}
export const rosterSQL = `FROM enrollments e JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id
 WHERE e.organization_id=?1 AND e.campus_id=?2 AND e.academic_year_id=?3 AND e.class_id=?4 AND (?5='' OR e.section_id=?5)
 AND e.status='active' AND s.enrollment_status='active'`;
export const rosterBindings=(org:string,t:Target)=>[org,t.campusId,t.academicYearId,t.classId,t.sectionId];
export function page<T>(items:T[],name:string) {return json({[name]:items.slice(0,PAGE),hasMore:items.length>PAGE});}
export function fileResponse(body:BodyInit,type:string,name:string,preview=false) {
  const encoded=encodeURIComponent(name.replace(/[\r\n]/g,"")).replace(/'/g,"%27");
  return new Response(body,{headers:{"content-type":type,"content-disposition":(preview?"inline":"attachment")+"; filename*=UTF-8''"+encoded,"cache-control":"private, no-store","x-content-type-options":"nosniff","content-security-policy":"sandbox"}});
}
export async function checkFile(file:FormDataEntryValue|null, images:false|true|"any"=false) {
  if(images==="any")return file instanceof File&&file.size>0&&file.size<=25*1024*1024?file:null;
  if (!(file instanceof File) || file.size<5 || file.size>10*1024*1024) return null;
  const data=new Uint8Array(await file.slice(0,8).arrayBuffer());
  if (file.type==="application/pdf" && String.fromCharCode(...data.slice(0,5))==="%PDF-") return file;
  if (images && file.type==="image/jpeg" && data[0]===255 && data[1]===216 && data[2]===255) return file;
  if (images && file.type==="image/png" && data.join(",")==="137,80,78,71,13,10,26,10") return file;
  return null;
}
