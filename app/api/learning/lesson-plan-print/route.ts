import {env} from 'cloudflare:workers';
import {authorize} from '../../../../lib/authorization';
import {enforceRateLimit,safeMetadata} from '../../../../lib/security';
import {PlanPrintError,planPrintOptions,planPrintData,lessonPlanHtml} from '../../../../lib/lesson-plan-print';
import {loadReportIdentity} from '../../../../lib/report-identity';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
export async function GET(request:Request){
 const a=await authorize();if(!a)return Response.json({error:'Sign in to a school account to print lesson plans.'},{status:403,headers});
 if(!await enforceRateLimit(a,'learning.plan.print',30,300))return Response.json({error:'Too many print requests. Please wait a moment.'},{status:429,headers});
 try{const q=new URL(request.url).searchParams;if(q.get('options')==='1')return Response.json(await planPrintOptions(env.DB,a,q),{headers});
 const format=q.get('format')||'json',layout=q.get('layout')||'full';if(!['json','print'].includes(format)||!['full','summary'].includes(layout))throw new PlanPrintError('Choose a supported print format.');
 const data=await planPrintData(env.DB,a,q);
 if(format==='json')return Response.json({period:data.period,units:data.units.map(u=>({id:u.id,code:u.code,title:u.title})),lessons:data.lessons.map(l=>({id:l.id,title:l.title,lesson_date:l.lesson_date,unit_code:l.unit_code,subject_name:l.subject_name,status:l.status})),canDraft:data.canDraft},{headers});
 await env.DB.prepare("INSERT INTO audit_logs(id,organization_id,actor_user_id,action,entity_type,outcome,metadata_json) VALUES(?1,?2,?3,'learning.lesson_plan.print','lms_lesson_plan','success',?4)").bind(crypto.randomUUID(),a.organizationId,a.userId,safeMetadata({period:data.period.mode,layout,units:data.units.length,lessons:data.lessons.length})).run();
 const profile=await loadReportIdentity(env.DB,a.organizationId,data.campusId||null);
 return new Response(lessonPlanHtml(data,profile.school,layout,profile),{headers:{...headers,'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'"}});
 }catch(e){return Response.json({error:e instanceof PlanPrintError?e.message:'Lesson plans could not be prepared. Please retry or narrow the selection.'},{status:e instanceof PlanPrintError?e.status:503,headers});}
}
