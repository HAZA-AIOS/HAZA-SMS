import {env} from "cloudflare:workers";
import {authorize} from "../../../../lib/authorization";
import {enforceRateLimit,requireSameOrigin} from "../../../../lib/security";
import {loadStaffPersonalProfile,saveStaffPersonalProfile,staffProfileSubject,validateStaffPersonalProfile,type StaffSchoolQualification} from "../../../../lib/staff-personal-profile";

export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const denied=()=>json({error:"This feature is only available from your own active staff account."},403);

export async function GET(){
  const a=await authorize();
  if(!a || !staffProfileSubject(a))return denied();
  const own=await loadStaffPersonalProfile(env.DB,a);
  if(!own)return denied();
  const school=await env.DB.prepare("SELECT id,degree,institution,field_of_study,completed_on FROM staff_qualifications WHERE organization_id=?1 AND staff_id=?2 ORDER BY completed_on DESC,id LIMIT 50").bind(a.organizationId,a.linkedStaffId).all<StaffSchoolQualification>();
  return json({profile:own.profile,staffName:own.staffName,schoolQualifications:school.results});
}

export async function PATCH(request:Request){
  const origin=requireSameOrigin(request);
  if(origin)return origin;
  const a=await authorize();
  if(!a || !staffProfileSubject(a))return denied();
  if(!await enforceRateLimit(a,"account.staff_profile.update",20,300))return json({error:"Too many updates. Try again in a few minutes."},429);
  const own=await loadStaffPersonalProfile(env.DB,a);
  if(!own)return denied();
  const proposed=validateStaffPersonalProfile(await request.json().catch(()=>null));
  if(!proposed.value)return json({error:proposed.error},400);
  const profile=await saveStaffPersonalProfile(env.DB,a,proposed.value,own.campusId);
  return profile?json({profile}):json({error:"Your profile changed in another tab or is no longer available. Reopen it before saving again."},409);
}
