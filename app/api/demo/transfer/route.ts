import {env} from "cloudflare:workers";
import {authorize} from "../../../../lib/authorization";
import {requireSameOrigin} from "../../../../lib/security";
import {demoGroups,demoSchoolId,demoSourceSchoolId,type DemoGroup} from "../../../../lib/demo-school";
import {transferDemoGroup} from "../../../../lib/demo-transfer";
import {demoSessionPrefix} from "../../../../lib/demo-session-cleanup";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
export async function POST(req:Request) {
  const origin=requireSameOrigin(req);if(origin)return origin;
  const auth=await authorize("backups.create");
  if(!auth?.organizationWide || auth.organizationId!==demoSourceSchoolId || auth.identityProvider!=="chatgpt" ||
    !await env.DB.prepare("SELECT 1 FROM membership_roles mr JOIN roles r ON r.id=mr.role_id WHERE mr.membership_id=?1 AND r.organization_id=?2 AND r.key='super_administrator' AND mr.campus_id IS NULL").bind(auth.membershipId,auth.organizationId).first())return reply({error:"School owner access is required."},403);
  const body=await req.json().catch(()=>null);
  if(body?.action==="reconcile"){
    const pattern=(await demoSessionPrefix(auth.organizationId))+"*";
    const counts=await env.DB.prepare(`SELECT cp.name campus,cp.organization_id school,
      (SELECT count(*) FROM students s WHERE s.organization_id=cp.organization_id AND s.home_campus_id=cp.id AND s.id GLOB ?3) students,
      (SELECT count(*) FROM staff s WHERE s.organization_id=cp.organization_id AND s.campus_id=cp.id AND s.id GLOB ?3) staff,
      (SELECT count(*) FROM lms_assessments a WHERE a.organization_id=cp.organization_id AND a.campus_id=cp.id AND a.id GLOB ?3) assessments,
      (SELECT count(*) FROM students s WHERE s.organization_id=cp.organization_id AND s.home_campus_id=cp.id AND s.id NOT GLOB ?3 AND
        (upper(s.admission_number) GLOB 'DEMO*' OR upper(s.admission_number) GLOB 'SAMPLE*' OR lower(trim(s.first_name)) IN ('demo','sample') OR lower(s.profile_notes) LIKE 'fictional%')) other_samples,
      (SELECT count(*) FROM staff s WHERE s.organization_id=cp.organization_id AND s.campus_id=cp.id AND s.id NOT GLOB ?3 AND
        (upper(s.employee_number) GLOB 'DEMO*' OR upper(s.employee_number) GLOB 'SAMPLE*' OR lower(trim(s.first_name)) IN ('demo','sample'))) other_staff,
      (SELECT count(*) FROM classes c WHERE c.organization_id=cp.organization_id AND c.campus_id=cp.id AND c.id NOT GLOB ?3 AND (upper(c.code) GLOB 'DEMO*' OR upper(c.name) GLOB 'DEMO*')) other_classes
      FROM campuses cp WHERE cp.organization_id IN (?1,?2) ORDER BY cp.organization_id,cp.is_main DESC,cp.name`).bind(auth.organizationId,demoSchoolId,pattern).all();
    return reply({campuses:counts.results});
  }
  if(!demoGroups.includes(body?.group)||!["preview","move"].includes(body?.action))return reply({error:"Choose a demo dataset."},400);
  const group=body.group as DemoGroup;
  try {
    const preview=await transferDemoGroup(env.DB,auth.organizationId,auth.userId,auth.membershipId,group,false);
    if(body.action==="preview")return reply(preview);
    if(preview.blockers.length || preview.needsBackup)return reply({...preview,error:preview.blockers.length?"School records still reference this dataset.":"Create a current school backup before moving published history."},409);
    const moved=await transferDemoGroup(env.DB,auth.organizationId,auth.userId,auth.membershipId,group,true);
    return reply({...moved,moved:true});
  } catch(error) {
    console.error("demo_school.transfer_failed",group,error instanceof Error?error.message.slice(0,220):"Database error");
    return reply({error:"The transfer could not complete. This dataset's changes were rolled back."},409);
  }
}
