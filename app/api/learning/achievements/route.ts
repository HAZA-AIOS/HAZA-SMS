import {env} from 'cloudflare:workers';
import {authorize} from '../../../../lib/authorization';
import {requireSameOrigin,enforceRateLimit} from '../../../../lib/security';
import {assessmentAudience,familyStudents} from '../../../../lib/assessment-safety';
import {badgeView,reconcileBadges,BADGE_CATALOG} from '../../../../lib/badge-achievements';
import {achievementVisible} from '../../../../lib/achievement-access';
import {certificateView} from '../../../../lib/lms-certificates';
export const dynamic='force-dynamic';
type Row=Record<string,any>;
const fail=(error:string,status=400)=>Response.json({error},{status});

async function paths(org:string){return (await env.DB.prepare('SELECT p.*,s.name subject_name,c.name class_name FROM lms_mastery_pathways p JOIN subjects s ON s.id=p.subject_id AND s.organization_id=p.organization_id JOIN classes c ON c.id=p.class_id AND c.organization_id=p.organization_id WHERE p.organization_id=?1 ORDER BY p.created_at DESC').bind(org).all<Row>()).results;}
export async function GET(request:Request){
 const a=await authorize('assignments.view');if(!a)return fail('Permission denied.',403);
 const role=assessmentAudience(a),q=new URL(request.url).searchParams,studentId=role==='student'?a.linkedStudentId||'':(q.get('studentId')||'').slice(0,80),pathwayId=(q.get('pathwayId')||'').slice(0,80),all=await paths(a.organizationId),allowed=[];
 for(const p of all)if(await achievementVisible(env.DB,a,p,studentId))allowed.push(p);
 const students:Row[]=[];
 if(role==='parent'){for(const id of await familyStudents(env.DB,a)){const row=await env.DB.prepare('SELECT id,first_name||\' \'||coalesce(last_name,\'\') name FROM students WHERE organization_id=?1 AND id=?2').bind(a.organizationId,id).first<Row>();if(row)students.push(row);}}
 else if(['manager','teacher'].includes(role))for(const p of allowed){const list=(await env.DB.prepare("SELECT DISTINCT s.id,s.first_name||' '||coalesce(s.last_name,'') name FROM enrollments e JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id WHERE e.organization_id=?1 AND e.campus_id=?2 AND e.academic_year_id=?3 AND e.class_id=?4 AND e.status='active' AND s.enrollment_status='active' ORDER BY name").bind(a.organizationId,p.campus_id,p.academic_year_id,p.class_id).all<Row>()).results;for(const st of list)if(!students.some(x=>x.id===st.id))students.push(st);}
 if(pathwayId&&!allowed.some(p=>p.id===pathwayId))return fail('Pathway or learner is not available in your scope.',404);
 const selected=pathwayId&&studentId?await badgeView(env.DB,a.organizationId,pathwayId,studentId):null;
 const history=selected?(await env.DB.prepare('SELECT e.action,e.created_at,e.reason,a.badge_key FROM lms_badge_events e JOIN lms_badge_awards a ON a.id=e.award_id AND a.organization_id=e.organization_id WHERE a.organization_id=?1 AND a.pathway_id=?2 AND a.student_id=?3 ORDER BY e.created_at DESC LIMIT 100').bind(a.organizationId,pathwayId,studentId).all<Row>()).results:[];
 return Response.json({catalog:BADGE_CATALOG,role,studentId,students,pathways:allowed.map(p=>({id:p.id,subject:p.subject_name,className:p.class_name,version:JSON.parse(p.policy_json).version,archived:!!p.retired_at})),badges:selected?.badges||[],levels:selected?.progress||[],history,certificate:selected?await certificateView(env.DB,a.organizationId,pathwayId,studentId):null,canIssue:['manager','teacher'].includes(role)&&a.permissions.has('assignments.manage')&&a.permissions.has('lms.review'),canRevoke:a.organizationWide&&a.permissions.has('lms.review')&&a.permissions.has('assignments.manage')},{headers:{'cache-control':'private, no-store'}});
}
export async function POST(request:Request){
 const same=requireSameOrigin(request);if(same)return same;const a=await authorize('assignments.view');if(!a)return fail('Permission denied.',403);
 if(!await enforceRateLimit(a,'learning.achievements',40,300))return fail('Too many award checks. Please wait.',429);
 const b=await request.json().catch(()=>null);if(!b||typeof b.pathwayId!=='string'||typeof b.studentId!=='string'||b.pathwayId.length>80||b.studentId.length>80)return fail('Choose a pathway and learner.');
 const p=(await paths(a.organizationId)).find(x=>x.id===b.pathwayId);if(!p||!await achievementVisible(env.DB,a,p,b.studentId))return fail('Pathway or learner is not available in your scope.',404);
 if(b.action==='revoke'){
  if(!a.organizationWide||!a.permissions.has('lms.review')||!a.permissions.has('assignments.manage'))return fail('Organization-wide review permission is required.',403);
  const reason=typeof b.reason==='string'?b.reason.trim():'';if(reason.length<10||reason.length>1000)return fail('Provide a revocation reason of 10–1,000 characters.');
  const award=await env.DB.prepare("SELECT * FROM lms_badge_awards WHERE organization_id=?1 AND pathway_id=?2 AND student_id=?3 AND id=?4").bind(a.organizationId,p.id,b.studentId,String(b.awardId||'')).first<Row>();if(!award)return fail('Award not found.',404);
  const now=Date.now();await env.DB.batch([
   env.DB.prepare("INSERT INTO lms_badge_events(id,organization_id,award_id,action,actor_user_id,evidence_json,reason,created_at) SELECT ?1,?2,id,'revoked',?3,evidence_json,?4,?5 FROM lms_badge_awards WHERE id=?6 AND organization_id=?2 AND status!='revoked'").bind(crypto.randomUUID(),a.organizationId,a.userId,reason,now,award.id),
   env.DB.prepare("UPDATE lms_badge_awards SET status='revoked',revocation_reason=?1,revoked_by=?2,updated_at=?3 WHERE id=?4 AND organization_id=?5 AND status!='revoked'").bind(reason,a.userId,now,award.id,a.organizationId)
  ]);return Response.json({ok:true,message:'Award revoked with a retained history.'});
 }
 if(b.action!=='evaluate')return fail('Invalid award action.');
 try{await reconcileBadges(env.DB,a.organizationId,p.id,b.studentId,a.userId);}catch{return fail('Evidence changed or is unavailable. Reload and recheck awards.',409);}
 return Response.json({ok:true,message:'Awards checked against current finalized mastery evidence.'});
}
